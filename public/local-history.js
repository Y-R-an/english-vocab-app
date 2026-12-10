// 本地历史：清单存在浏览器里，不上传。每个条目单独一个 key，索引只存标题和时间。
// 这样首页列目录不用把整份 payload 读出来，删一条也不重写全部。
const INDEX_KEY = 'evs-history-index-v1';
const ITEM_PREFIX = 'evs-history-item-v1:';
const MAX_ITEMS = 100;

const esc = (s) => String(s == null ? '' : s);
const now = () => Date.now();

function store() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function uid() {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  } catch { /* 老浏览器 */ }
  return 'h' + now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function readIndex() {
  const ls = store();
  if (!ls) return [];
  try {
    const arr = JSON.parse(ls.getItem(INDEX_KEY) || '[]');
    if (!Array.isArray(arr)) return [];
    return arr.filter((it) => it && typeof it.id === 'string' && it.id);
  } catch {
    return [];
  }
}

function writeIndex(list) {
  const ls = store();
  if (!ls) return;
  ls.setItem(INDEX_KEY, JSON.stringify(list.slice(0, MAX_ITEMS)));
}

function itemKey(id) {
  return ITEM_PREFIX + id;
}

// 从清单内容里取一个能认出来的标题：正文第一句前 9 个词。
export function deriveTitle(payload) {
  const src = String((payload && payload.source) || '').replace(/\s+/g, ' ').trim();
  if (!src) {
    const first = payload && Array.isArray(payload.words) && payload.words[0];
    return first && first.base ? String(first.base) : '未命名清单';
  }
  const first = (src.match(/^.*?[.!?](?=\s|$)/) || [src])[0].trim();
  const words = first.split(/\s+/).filter(Boolean);
  const short = words.slice(0, 9).join(' ');
  return (short || '未命名清单') + (words.length > 9 ? '…' : '');
}

function publicItem(rec) {
  return {
    id: rec.id,
    title: rec.title || '未命名清单',
    created_at: rec.createdAt || rec.updatedAt || now(),
    updated_at: rec.updatedAt || rec.createdAt || now(),
  };
}

export function listHistory() {
  const ls = store();
  if (!ls) return [];
  const out = [];
  for (const entry of readIndex()) {
    let rec = null;
    try { rec = JSON.parse(ls.getItem(itemKey(entry.id)) || 'null'); } catch { rec = null; }
    if (!rec || !rec.payload) continue;
    out.push(publicItem(rec));
  }
  out.sort((a, b) => b.updated_at - a.updated_at);
  return out;
}

export function countHistory() {
  return listHistory().length;
}

export function getHistory(id) {
  const ls = store();
  if (!ls || !id) return null;
  try {
    const rec = JSON.parse(ls.getItem(itemKey(String(id))) || 'null');
    if (!rec || !rec.payload) return null;
    return { id: rec.id, title: rec.title || '未命名清单', created_at: rec.createdAt, updated_at: rec.updatedAt, payload: rec.payload };
  } catch {
    return null;
  }
}

function prune(keepId) {
  const list = readIndex();
  while (list.length > MAX_ITEMS) {
    const last = list.pop();
    if (last && last.id !== keepId) {
      try { store().removeItem(itemKey(last.id)); } catch { /* 忽略 */ }
    }
  }
  writeIndex(list);
  return list;
}

export function saveHistory({ id, title, payload } = {}) {
  const ls = store();
  if (!ls) throw new Error('这个浏览器不允许本地保存');
  if (!payload) throw new Error('没有内容可保存');
  const recId = String(id || uid());
  const old = (() => {
    try { return JSON.parse(ls.getItem(itemKey(recId)) || 'null'); } catch { return null; }
  })();
  const rec = {
    id: recId,
    title: String(title || (old && old.title) || deriveTitle(payload)).slice(0, 120),
    createdAt: (old && old.createdAt) || now(),
    updatedAt: now(),
    payload,
  };
  const write = () => {
    ls.setItem(itemKey(recId), JSON.stringify(rec));
    const list = readIndex().filter((it) => it.id !== recId);
    list.unshift({ id: recId, title: rec.title, updated_at: rec.updatedAt });
    writeIndex(list);
    prune(recId);
  };
  try {
    write();
  } catch (err) {
    // 配额满了：先丢掉最旧的 20 条，再试一次。
    const list = readIndex();
    for (const it of list.slice(-20)) {
      if (it.id === recId) continue;
      try { ls.removeItem(itemKey(it.id)); } catch { /* 忽略 */ }
    }
    writeIndex(list.slice(0, Math.max(0, list.length - 20)));
    try { write(); } catch {
      throw new Error('本地空间不够了，删掉几份旧清单再试');
    }
  }
  return publicItem(rec);
}

export function deleteHistory(id) {
  const ls = store();
  if (!ls || !id) return false;
  try { ls.removeItem(itemKey(String(id))); } catch { /* 忽略 */ }
  writeIndex(readIndex().filter((it) => it.id !== String(id)));
  return true;
}

export function clearHistory() {
  const ls = store();
  if (!ls) return;
  for (const it of readIndex()) {
    try { ls.removeItem(itemKey(it.id)); } catch { /* 忽略 */ }
  }
  try { ls.removeItem(INDEX_KEY); } catch { /* 忽略 */ }
}
