import { analyzeSense, readAnswers, directMessages, planBatch, promote, resolveChoice } from '../src/context-sense.js';
import { notify as defaultNotify } from './notice.js';

let appChatCompletion;
async function defaultComplete(messages, maxTokens, opts) {
  if (!appChatCompletion) appChatCompletion = (await import('./ai-config.js')).chatCompletion;
  return appChatCompletion(messages, maxTokens, opts);
}

// 仅缓存文章摘要、位置、候选编号或补充短义。
async function articleKey(text) {
  if (!globalThis.crypto?.subtle) return null;
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return 'folio:senses:v1:' + Array.from(new Uint8Array(hash), b=>b.toString(16).padStart(2,'0')).join('');
}

// 单次回答上限只防止输出被截断，不是整篇 Token 预算；后面的批次会继续复核。
const SENSE_TOKENS = 4000;
const DIRECT_TOKENS = 1200;
const DIRECT_GROUP = 4;
const MAX_PARALLEL = 6;
const DEFAULT_RETRY_DELAYS = [800, 2000, 5000];
const DEFAULT_AUTO_RETRY_DELAYS = [4000, 12000, 30000];

// 账号或配置错误影响所有请求，输入错误只影响本组，临时故障才自动重试。
function failureKind(err) {
  const msg = String(err?.message || err || '');
  const code = String(err?.code || msg).toLowerCase();
  const upstream = msg.match(/upstream (\d{3})\b/i);
  const status = Number(upstream?.[1] || err?.status || msg.match(/\b(4\d\d|5\d\d)\b/)?.[1]);
  if ([401,402,403,404].includes(status) ||
      /^(login-required|no-credits|no-key|bad-origin|missing-key|private-provider|invalid_api_key|insufficient_quota)$/.test(code) ||
      /API Key 被拒绝|积分|余额|欠费|未登录|请先登录|需要登录|没有可用|未配置|云端接口未接入|insufficient (balance|quota)|invalid api key/i.test(msg)) return 'service';
  if (status===429 || code==='too-many' || /限流/.test(msg)) return 'rate';
  if ((status>=400 && status<500 && status!==408) || /不支持|提示词太长|没有要发送/.test(msg)) return 'group';
  return 'transient';
}

export function createReview({
  doc, dict, selected, available, changed,
  complete = defaultComplete,
  wait = ms => new Promise(resolve=>setTimeout(resolve, ms)),
  notify = defaultNotify,
  retryDelays = DEFAULT_RETRY_DELAYS,
  autoRetryDelays = DEFAULT_AUTO_RETRY_DELAYS,
}) {
  const key = articleKey(doc.text).catch(()=>null);
  const analyses = new Map();
  let lastNotice;
  function explain(message) {
    if (disposed || lastNotice === message) return;
    lastNotice = message;
    try { notify?.(message); } catch { /* 提示条不可用时也不能中断复核 */ }
  }
  let timer, active, refill, disposed = false;
  let retryTimer, serviceBlocked = false, rateLimited = false, lastError = '';
  const rounds = new Map();
  const deferred = new Set();
  const failed = new Set();
  function rowFor(w) {
    // 词族关系仅用于分组。没有独立出现位置的词走普通词典流程。
    if (!w.gis.length) return null;
    const gi = w.gis.includes(w.gi) ? w.gi : w.gis[0];
    if (!analyses.has(gi)) analyses.set(gi, analyzeSense(dict, doc, gi));
    return analyses.get(gi);
  }
  function local(w) {
    if (w.contextSense) return w.contextSense;
    const row = rowFor(w);
    if (row?.local) w.contextSense = promote(row.local, 'local');
    return w.contextSense;
  }
  const pending = () => selected().filter(w=>!local(w)).map(rowFor).filter(Boolean)
    .sort((a,b)=>Number(!b.candidates.length)-Number(!a.candidates.length) || a.gi-b.gi);
  function schedule() {
    clearTimeout(timer);
    if (disposed || retryTimer || serviceBlocked || rateLimited) return;
    const n = pending().filter(row=>!failed.has(row.gi)).length;
    if (n) timer = setTimeout(()=>{ timer = null; flush(); }, n < 4 ? 320 : 100);
  }
  const memory = { version:3, picks:{} };
  function failGroup(rows, error) {
    const kind = failureKind(error);
    const labels = {'login-required':'请先登录云端', 'no-credits':'云端积分不足', 'no-key':'云端未配置密钥'};
    lastError = labels[error.code || error.message] || String(error.message || error);
    if (kind==='service') {
      serviceBlocked = true;
      deferred.clear();
      return;
    }
    // 限流涉及整个接口，补查时同样先暂停；未发送的词不消耗重试轮数。
    if (kind==='rate') rateLimited = true;
    for (const {gi} of rows) {
      failed.add(gi);
      if (kind!=='group' && (rounds.get(gi) || 0)<autoRetryDelays.length) deferred.add(gi);
    }
  }

  // 同一轮结束后只设一个定时器。某一组成功不能重置其他位置的重试次数。
  function armAutoRetry() {
    if (disposed || serviceBlocked || !deferred.size || retryTimer) return;
    let delay = 0;
    for (const gi of deferred) delay = Math.max(delay,autoRetryDelays[rounds.get(gi) || 0]);
    retryTimer = setTimeout(()=>{
      retryTimer = null;
      if (disposed || serviceBlocked) return;
      for (const gi of deferred) {
        rounds.set(gi,(rounds.get(gi) || 0)+1);
        failed.delete(gi);
      }
      deferred.clear();
      rateLimited = false;
      flush();
    },delay);
  }
  async function process(id) {
    if (disposed) return;
    const record = memory;
    try {
      const stored = id && JSON.parse(localStorage.getItem(id));
      if (stored?.picks) {
        for (const [gi,value] of Object.entries(stored.picks)) {
          if (!value || (stored.version !== 3 && (typeof value==='number'||['faint','delicate','brown'].includes(doc.tokens[gi]?.base)))) continue;
          record.picks[gi] = value;
        }
      }
    } catch { /* 禁用存储时仍然可以复核 */ }
    const apply = () => {
      if (disposed) return;
      let updated = false;
      for (const w of selected()) {
        if (w.contextSense) continue;
        const row = rowFor(w);
        const choice = row && resolveChoice(record.picks[row.gi], row);
        if (!choice) continue;
        w.contextSense = promote(choice, 'ai');
        updated = true;
      }
      if (updated) changed();
    };
    apply();
    if (disposed || !pending().length) return;
    if (!available()) return explain('部分语境义待确认。登录云端或配置 AI 服务后可复核。');
    const save = () => {
      try { if (id) localStorage.setItem(id, JSON.stringify(record)); } catch { /* 继续使用内存缓存 */ }
    };
    const contentOf = result => result && typeof result === 'object' && 'content' in result ? result.content : result;
    let throttled=0;
    async function callWithRetry(messages, maxTokens) {
      for (let attempt = 0; ; attempt++) {
        if (disposed) return null;
        if (serviceBlocked || rateLimited) throw Object.assign(Error(lastError),{status:serviceBlocked?403:429});
        try { return await complete(messages, maxTokens, {task:'sense'}); }
        catch (e) {
          const kind = failureKind(e);
          if (disposed || kind==='service' || kind==='group' || attempt>=retryDelays.length) throw e;
          if (kind==='rate') throttled++;
          try { await wait(retryDelays[attempt]); }
          finally { if (kind==='rate') throttled--; }
        }
      }
    }
    async function askGroup(rows, messages, maxTokens) {
      let answers;
      try {
        const result = await callWithRetry(messages, maxTokens);
        if (disposed) return { missing: [], error: null };
        answers = readAnswers(contentOf(result), rows);
      } catch (err) {
        if (disposed) return { missing: [], error: null };
        return { missing: rows.slice(), error: err };
      }
      const missing = [];
      rows.forEach((row, i) => {
        const choice = answers[i];
        if (choice == null || !resolveChoice(choice, row)) missing.push(row);
        else {
          record.picks[row.gi] = choice;
          rounds.delete(row.gi);
        }
      });
      if (missing.length < rows.length) {
        save();
        apply();
      }
      return { missing, error: null };
    }
    // 位置而非词形是并发任务的唯一键。同一位置依次尝试批量、补查、单词补查。
    const busy = new Set(), stages = new Map();
    const running = ()=>!disposed && !serviceBlocked && !rateLimited && available();
    function take(rows) {
      const free = rows.filter(r=>!busy.has(r.gi) && !failed.has(r.gi));
      if (!free.length) return null;
      const single = free.find(r=>stages.get(r.gi)===2);
      const retry = single ? [single] : free.filter(r=>stages.get(r.gi)===1).slice(0,DIRECT_GROUP);
      if (retry.length) return {rows:retry,messages:directMessages(retry),direct:true};
      return planBatch(free);
    }
    async function run(batch) {
      const {rows,messages,direct} = batch;
      for (const r of rows) busy.add(r.gi);
      try {
        const {missing,error}=await askGroup(rows,messages,direct?DIRECT_TOKENS:SENSE_TOKENS);
        if (disposed) return;
        if (error) return failGroup(rows,error);
        for (const {gi} of missing) {
          if (!direct) stages.set(gi,1);
          else if (rows.length>1) stages.set(gi,2);
          else failed.add(gi);
        }
      } finally {
        for (const r of rows) busy.delete(r.gi);
      }
    }
    // 首个请求先发出，下一轮事件循环开放剩余通道，立即返回的鉴权错误无需扩散。
    let slots=1, count=0, ramp;
    try {
      await new Promise((resolve,reject)=>{
        function pump() {
          try {
            if (running() && count<slots && !throttled) {
              const rows=pending();
              while (count<slots && running() && !throttled) {
                const batch=take(rows);
                if (!batch) break;
                count++;
                run(batch).then(()=>{count--;pump()},reject);
              }
            }
            if (!count) resolve();
          } catch(err) { reject(err); }
        }
        refill=pump;
        ramp=setTimeout(()=>{slots=MAX_PARALLEL;pump()},0);
        pump();
      });
    } finally {
      clearTimeout(ramp);
      refill=null;
    }
    if (!disposed && !pending().length) lastError = '';
    if (pending().length && !disposed) {
      explain(lastError ? '语境复核未完成，可重试或手动选义。' + lastError.slice(0,80) : '仍有语境义待确认。生成清单前可重试或手动选义。');
    }
  }
  function flush(retry=false) {
    clearTimeout(timer);
    if (active) { refill?.(); return active; }
    if (retry) {
      clearTimeout(retryTimer);
      retryTimer = null;
      failed.clear();
      deferred.clear();
      rounds.clear();
      serviceBlocked = false;
      rateLimited = false;
      lastNotice = null;
      lastError = '';
    }
    if (disposed || serviceBlocked || rateLimited || retryTimer || !pending().length) return Promise.resolve();
    const locks = globalThis.navigator?.locks;
    active = key.then(id => id && locks ? locks.request(id, ()=>process(id)) : process(id))
      .catch(err=>{
        if (disposed) return;
        lastError = String(err.message || err || '');
        for (const row of pending()) failed.add(row.gi);
        explain('语境复核未完成，可重试或手动选义。' + lastError.slice(0,80));
      }).finally(()=>{ active=null; armAutoRetry(); });
    return active;
  }
  return {local,rowFor,schedule,flush,get active(){return active},get error(){return lastError;},dispose(){disposed=true;clearTimeout(timer);clearTimeout(retryTimer);}};
}
