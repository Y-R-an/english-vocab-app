// 浏览器侧的 AI 服务商配置。默认走云端；用户也可以加自己的 Key。
// 注意：Web 版只能存在 localStorage，换设备不同步；桌面/移动端后续接系统安全存储。
import { PROVIDER_PRESETS, normalizeProvider, providerCost } from '/src/providers.js';
import { glossMessages, grammarMessages, translateMessages, phraseMessages, alignMessages, titleMessages, correctMessages, parseJsonLoose, normalizeGlosses, normalizeGrammar, normalizeTranslations, normalizePhrase, normalizeAlign, normalizeTitle, normalizeCorrection } from '/src/ai.js';

const KEY = 'ai-provider-v1';

export function defaultConfig() {
  return { version: 1, defaultProviderId: 'cloud', providers: [] };
}

export function loadAiConfig() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!raw || typeof raw !== 'object') return defaultConfig();
    const providers = (Array.isArray(raw.providers) ? raw.providers : [])
      .map(normalizeProvider)
      .filter((p) => p && p.kind === 'openai-compatible');
    const ids = new Set(providers.map((p) => p.id));
    return {
      version: 1,
      defaultProviderId: ids.has(raw.defaultProviderId) ? raw.defaultProviderId : 'cloud',
      providers,
    };
  } catch {
    return defaultConfig();
  }
}

export function saveAiConfig(cfg) {
  const providers = (cfg.providers || []).map(normalizeProvider).filter(Boolean);
  const ids = new Set(providers.map((p) => p.id));
  const out = {
    version: 1,
    defaultProviderId: ids.has(cfg.defaultProviderId) ? cfg.defaultProviderId : 'cloud',
    providers,
  };
  localStorage.setItem(KEY, JSON.stringify(out));
  return out;
}

export function activeProvider() {
  const cfg = loadAiConfig();
  if (cfg.defaultProviderId === 'cloud') return null;
  return cfg.providers.find((p) => p.id === cfg.defaultProviderId) || null;
}

export function providerPayload() {
  const p = activeProvider();
  if (!p) return null;
  return {
    id: p.id, label: p.label, kind: p.kind, baseUrl: p.baseUrl,
    model: p.model, apiKey: p.apiKey, priceIn: p.priceIn, priceOut: p.priceOut,
  };
}

export function isByok() {
  return Boolean(activeProvider());
}

export function setActiveProvider(id) {
  const cfg = loadAiConfig();
  if (id !== 'cloud' && !cfg.providers.some((p) => p.id === id)) return cfg;
  return saveAiConfig({ ...cfg, defaultProviderId: id });
}

export function saveProvider(input) {
  const p = normalizeProvider(input);
  if (!p || p.kind !== 'openai-compatible') return { ok: false, error: '请填写名称、接口地址和模型' };
  if (!p.apiKey && !/^(localhost|127\.0\.0\.1|::1)$/i.test(new URL(p.baseUrl).hostname)) {
    return { ok: false, error: '这个地址需要 API Key' };
  }
  const cfg = loadAiConfig();
  const i = cfg.providers.findIndex((x) => x.id === p.id);
  if (i >= 0) cfg.providers[i] = p; else cfg.providers.push(p);
  const out = saveAiConfig({ ...cfg, defaultProviderId: p.id });
  return { ok: true, config: out, provider: p };
}

export function removeProvider(id) {
  const cfg = loadAiConfig();
  const providers = cfg.providers.filter((p) => p.id !== id);
  return saveAiConfig({ ...cfg, providers, defaultProviderId: cfg.defaultProviderId === id ? 'cloud' : cfg.defaultProviderId });
}

export function presetOf(id) {
  return PROVIDER_PRESETS.find((p) => p.id === id) || null;
}

export function maskKey(key) {
  const s = String(key || '');
  if (!s) return '（无 Key）';
  if (s.length <= 8) return '••••';
  return s.slice(0, 4) + '••••' + s.slice(-4);
}


// ---------- 浏览器直连（BYOK） ----------
// 静态 PWA 没有 Node 代理，所以用户自带 Key 时由浏览器直接请求服务商的
// OpenAI 兼容 /chat/completions。账号/积分/历史等接口保留，但这里不依赖它们。
function requestTimeout(ms) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  return { signal: ctl.signal, done: () => clearTimeout(t) };
}

function directError(err) {
  if (err && err.name === 'AbortError') return new Error('请求超时：服务商 45 秒内没有返回');
  return new Error('浏览器直连失败：这个服务商可能不允许跨域（CORS）。可换 DeepSeek / Kimi / 通义 / OpenRouter / 硅基流动；以后也可以接回代理接口。');
}

// 重做时追加的一条系统指令：告诉模型上一轮哪里不够，别原样返回同一个答案
const RETRY_HINT = {
  miss: '上一轮你漏掉了一些条目。这次逐条处理，每一条都必须给出结果，不许省略。',
  bad: '用户判定上一轮的结果不准确。重新判断一遍，给出更准确的结果，不要重复上一轮的说法。',
};

async function postChat(p, messages, maxTokens, opts) {
  const retry = opts && opts.retry;
  const msgs = retry ? messages.concat([{ role: 'system', content: RETRY_HINT[retry] || RETRY_HINT.bad }]) : messages;
  const body = {
    model: p.model,
    messages: msgs,
    temperature: retry ? 0.35 : 0.1,
    max_tokens: maxTokens || 700,
    response_format: { type: 'json_object' },
  };
  // 重做要多想一步：支持 reasoning_effort 的服务商会真的加长思考，不认的下面会退回去
  if (retry) body.reasoning_effort = 'high';
  const headers = { 'content-type': 'application/json' };
  if (p.apiKey) headers.authorization = 'Bearer ' + p.apiKey;
  const send = async () => {
    const t = requestTimeout(45000);
    try {
      return await fetch(p.baseUrl + '/chat/completions', {
        method: 'POST', headers, body: JSON.stringify(body), signal: t.signal,
      });
    } finally { t.done(); }
  };
  let res;
  try { res = await send(); } catch (err) { throw directError(err); }
  // 兼容接口对这个那个字段的支持参差：报错点名的那个摘掉再来一次，别整条失败
  for (let i = 0; i < 2 && (res.status === 400 || res.status === 422); i++) {
    const text = await res.text().catch(() => '');
    const drop = /reasoning/i.test(text) ? 'reasoning_effort'
      : /response_format|json_object/i.test(text) ? 'response_format' : '';
    if (!drop) throw new Error('服务商返回 ' + res.status + '：' + text.slice(0, 180));
    delete body[drop];
    try { res = await send(); } catch (err) { throw directError(err); }
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    if (res.status === 401 || res.status === 403) throw new Error('API Key 被拒绝（' + res.status + '），检查 Key 或模型权限');
    if (res.status === 429) throw new Error('服务商限流（429），等一会儿再试');
    throw new Error('服务商返回 ' + res.status + '：' + text.slice(0, 180));
  }
  const j = await res.json().catch(() => null);
  const content = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
  const parsed = parseJsonLoose(String(content || ''));
  if (!parsed) throw new Error('模型没有返回可解析的 JSON');
  return { parsed, usage: (j && j.usage) || {} };
}

function byokCall(p, payload) {
  const task = payload && payload.task;
  const opts = payload && payload.retry ? { retry: payload.retry } : undefined;
  if (task === 'gloss') {
    const items = (Array.isArray(payload.items) ? payload.items : [])
      .map((it) => ({ w: String(it && it.w || '').toLowerCase().slice(0, 40), ctx: String(it && it.ctx || '').slice(0, 240) }))
      .filter((it) => it.w).slice(0, 40).sort((a, b) => a.w.localeCompare(b.w));
    if (!items.length) throw new Error('没有要补释义的词');
    return postChat(p, glossMessages(items), 600, opts).then(({ parsed, usage }) => {
      const map = normalizeGlosses(parsed, items);
      const data = [...map.entries()].map(([w, v]) => ({ w, pos: v.pos, zh: v.zh }));
      return { ok: true, mode: 'byok', items: data, usage: providerCost(usage, p) };
    });
  }
  if (task === 'grammar') {
    const sentence = String(payload.sentence || '').trim().slice(0, 600);
    if (!sentence) throw new Error('没有句子');
    return postChat(p, grammarMessages(sentence), 1200, opts).then(({ parsed, usage }) => {
      const data = normalizeGrammar(parsed, sentence);
      const main = Object.assign({}, data);
      delete main.dropped;
      return { ok: true, mode: 'byok', data: main, dropped: data.dropped, usage: providerCost(usage, p) };
    });
  }
  if (task === 'phrase') {
    const text = String(payload.text || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    const count = Number(payload.count);
    if (!text || !Number.isInteger(count) || count < 5 || count > 40) throw new Error('选区不合适');
    return postChat(p, phraseMessages(text, count), 300, opts).then(({ parsed, usage }) => ({
      ok: true, mode: 'byok', data: normalizePhrase(parsed, count), usage: providerCost(usage, p),
    }));
  }
  if (task === 'translate') {
    const sentences = (Array.isArray(payload.sentences) ? payload.sentences : [])
      .map((s) => String(s || '').trim().slice(0, 600)).filter(Boolean).slice(0, 8);
    if (!sentences.length) throw new Error('没有句子');
    return postChat(p, translateMessages(sentences), 1400, opts).then(({ parsed, usage }) => {
      const map = normalizeTranslations(parsed, sentences);
      return { ok: true, mode: 'byok', items: [...map.entries()].map(([i, zh]) => ({ i, zh })), usage: providerCost(usage, p) };
    });
  }
  if (task === 'align') {
    const sentence = String(payload.sentence || '').trim().slice(0, 600);
    const blanks = (Array.isArray(payload.blanks) ? payload.blanks : []).map((w) => String(w || '').trim().slice(0, 40)).filter(Boolean).slice(0, 12);
    if (!sentence || !blanks.length) throw new Error('没有要挖的空');
    return postChat(p, alignMessages(sentence, blanks), 800, opts).then(({ parsed, usage }) => {
      const data = normalizeAlign(parsed, blanks.length);
      if (!data) throw new Error('模型没有给出可用的译文对齐');
      return { ok: true, mode: 'byok', data, usage: providerCost(usage, p) };
    });
  }
  if (task === 'title') {
    const text = String(payload.text || '').replace(/\s+/g, ' ').trim().slice(0, 1600);
    if (!text) throw new Error('没有文本');
    return postChat(p, titleMessages(text), 120, opts).then(({ parsed, usage }) => {
      const title = normalizeTitle(parsed);
      if (!title) throw new Error('模型没有给出标题');
      return { ok: true, mode: 'byok', title, usage: providerCost(usage, p) };
    });
  }
  if (task === 'correct') {
    const text = String(payload.text || '').replace(/\r\n?/g, '\n').trim().slice(0, 6000);
    if (!text) throw new Error('没有要纠错的文本');
    return postChat(p, correctMessages(text), 2200, opts).then(({ parsed, usage }) => {
      const data = normalizeCorrection(parsed, text);
      if (!data) throw new Error('模型没有给出可用的纠错结果');
      return { ok: true, mode: 'byok', data, usage: providerCost(usage, p) };
    });
  }
  return Promise.reject(new Error('不支持的 AI 任务：' + task));
}

// 用量订阅：页面自己做累计（控件坞里显示本轮 token 与估算金额）。
// 回调参数是 { mode, task, usage, provider?, charged?, balance? }。
const usageFns = new Set();
export function onAiUsage(fn) {
  if (typeof fn === 'function') usageFns.add(fn);
  return () => usageFns.delete(fn);
}
function emitUsage(detail) {
  for (const fn of usageFns) { try { fn(detail); } catch { /* 订阅者自己的错不连累调用方 */ } }
  try { window.dispatchEvent(new CustomEvent('ai-usage', { detail })); } catch { /* 非浏览器环境忽略 */ }
}

// 所有页面统一走这里：有自带 Key 就浏览器直连；否则回落到云端 /api/ai。
export async function callAi(payload) {
  const p = activeProvider();
  let out;
  if (p) {
    out = await byokCall(p, payload);
    emitUsage({ mode: 'byok', task: payload && payload.task, usage: out.usage, provider: p });
    return out;
  }
  let res;
  try {
    res = await fetch('/api/ai', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
    });
  } catch {
    throw new Error('云端接口未接入：去「AI 服务」加一个自己的 Key，或部署后端后再用云端');
  }
  const text = await res.text().catch(() => '');
  let j = null;
  try { j = JSON.parse(text); } catch { j = null; }
  if (!res.ok || !j || !j.ok) {
    const msg = j && (j.message || j.error) || ('云端接口未接入（HTTP ' + res.status + '）');
    throw new Error(String(msg));
  }
  if (j.usage) emitUsage({ mode: 'cloud', task: payload && payload.task, usage: j.usage, charged: j.charged, balance: j.balance });
  return j;
}
