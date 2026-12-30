// 中文金额统一用十亿分之一元存储。流水与汇总在同一事务内写入，跨标签页不会覆盖。
const tasks = {
  sense: '语境选义',
  gloss: '补释义',
  correct: '文本纠错',
  phrase: '短语',
  grammar: '语法',
  translate: '翻译',
  align: '译文对齐',
  title: '标题',
  chat: '对话',
};
const empty = () => ({ total: 0, baseline: 0, unknown: 0, accounts: {} });
let db, channel;
function open() {
  return (db ||= new Promise((resolve, reject) => {
    const req = indexedDB.open('folio-costs', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('summary');
      req.result.createObjectStore('events', { autoIncrement: true });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}
export const money = (n) => '¥' + (n / 1e9).toFixed(3);
export function reconcile(previous, current) {
  if (!previous || current.currency !== 'CNY' || previous.currency !== current.currency)
    return '余额快照';
  const delta = Math.round((previous.total - current.total) * 1e9);
  const local = current.spent - previous.spent;
  if (delta < 0 || current.gift !== previous.gift) return '充值或赠金变动，未调整费用';
  if (!local || !delta || Math.abs(delta - local) > 5000 || current.unknown !== previous.unknown)
    return '差额无法归因，保留估算';
  return '与本地估算相符';
}
export async function ledger(entry) {
  const store = await open();
  return new Promise((resolve, reject) => {
    const tx = store.transaction(['events', 'summary'], entry ? 'readwrite' : 'readonly');
    const summary = tx.objectStore('summary'),
      request = summary.get(1);
    let s;
    request.onsuccess = () => {
      s = request.result || empty();
      if (!entry) return;
      const account = (s.accounts['id:' + entry.account] ||= { spent: 0, unknown: 0 });
      if (entry.kind === 'reset') s.baseline = s.total;
      if (entry.kind === 'usage') {
        if(entry.requestId){
          const ids=account.recentIds??=[];
          if(ids.includes(entry.requestId))return;
          ids.push(entry.requestId);
          if(ids.length>256)ids.shift();
        }
        if (entry.cost === null) {
          account.unknown++;
          s.unknown++;
        } else {
          account.spent += entry.cost;
          s.total += entry.cost;
        }
      }
      if (entry.kind === 'balance') {
        entry.spent = account.spent;
        entry.unknown = account.unknown;
        entry.result = reconcile(account.last, entry);
        // 金额差异只记入对账流水。余额接口没有单次请求标识，不能据此推断归属。
        account.last = entry;
      }
      tx.objectStore('events').add(entry);
      summary.put(s, 1);
    };
    tx.oncomplete = () => {
      resolve(s);
      if (entry) {
        channel?.postMessage(1);
        window.dispatchEvent(new Event('folio-cost'));
      }
    };
    tx.onabort = () => reject(tx.error);
  });
}
export function accountOf(provider) {
  return provider ? 'byok:' + provider.id : 'cloud';
}
export function record({ task, provider, usage = {}, model, scope }) {
  const n = usage?.costYuan;
  const input = Number(usage?.promptTokens || usage?.prompt_tokens || 0),
    output = Number(usage?.completionTokens || usage?.completion_tokens || 0);
  const tokens = Number(usage?.totalTokens || usage?.total_tokens || input + output);
  const cost = tokens && Number.isFinite(n) && n >= 0 ? Math.round(n * 1e9) : null;
  return ledger({
    kind: 'usage',
    time: Date.now(),
    account: accountOf(provider),
    task,
    scope,
    requestId:usage?.requestId,
    priceVersion:usage?.priceVersion,
    miss:usage?.cacheMiss??null,
    model: usage?.model || provider?.model || model || '云端',
    input,
    output,
    tokens,
    hit: usage?.cacheHit ?? null,
    cost,
  });
}
export async function showLedger(onClose) {
  const dialog = document.createElement('dialog');
  dialog.className = 'cost-log';
  dialog.innerHTML =
    '<button type="button">返回</button><h2>费用统计</h2><p>按设备记录 · 金额按服务商单价估算</p><div></div><button type="button">查看更多</button>';
  document.body.append(dialog);
  dialog.showModal();
  dialog.firstChild.onclick = () => dialog.close();
  dialog.onclose = () => {
    dialog.remove();
    onClose?.();
  };
  let before;
  async function page() {
    const db = await open();
    const cursor = db
      .transaction('events')
      .objectStore('events')
      .openCursor(before ? IDBKeyRange.upperBound(before, true) : null, 'prev');
    let count = 0;
    cursor.onsuccess = () => {
      const c = cursor.result;
      if (!c) {
        dialog.lastChild.hidden = true;
        return;
      }
      const e = c.value,
        row = document.createElement('p');
      row.textContent =
        new Date(e.time).toLocaleString() +
        ' · ' +
        (e.kind === 'usage'
          ? [
              e.model,
              tasks[e.task] || e.task,
              e.tokens +
                ' tokens（输入 ' +
                e.input +
                '，输出 ' +
                e.output +
                '，缓存命中 ' +
                (e.hit ?? '—') + '，未命中 ' + (e.miss ?? '—') + ' · '+(e.priceVersion||'历史估算')+
                '）',
              e.cost === null ? '待核算' : '¥' + (e.cost / 1e9).toFixed(6),
            ].join(' · ')
          : e.kind === 'reset'
            ? '重置临时计费'
            : e.currency + ' ' + e.total + ' · ' + e.result);
      dialog.querySelector('div').append(row);
      before = c.key;
      if (++count < 50) c.continue();
    };
  }
  dialog.lastChild.onclick = page;
  try {
    const s = await ledger();
    dialog.querySelector('p').textContent =
      '本机累计 ' + money(s.total) + ' · 临时 ' + money(s.total - s.baseline) + ' · 按服务商单价估算';
    await page();
  } catch {
    dialog.querySelector('p').textContent = '本地流水不可用';
  }
}
if (typeof window !== 'undefined' && typeof indexedDB !== 'undefined') {
  // 第一次读写时再打开本机数据库。
  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel('folio-cost');
    channel.onmessage = () => window.dispatchEvent(new Event('folio-cost'));
  }
}
