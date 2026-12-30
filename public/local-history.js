// 本地历史：清单存在浏览器里，不上传。每个条目单独一个 key，索引只存标题和时间。
// 这样首页列目录不用把整份 payload 读出来，删一条也不重写全部。
const INDEX_KEY = 'evs-history-index-v1';
const ITEM_PREFIX = 'evs-history-item-v1:';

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
  ls.setItem(INDEX_KEY, JSON.stringify(list));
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
    branchOf: rec.branchOf || '',
    counts: ['words', 'phrases', 'sentences'].map(k => rec.payload[k]?.length || 0),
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
    return { ...publicItem(rec), payload: { ...rec.payload, historyId: rec.id } };
  } catch {
    return null;
  }
}

export function saveHistory({ id, title, payload, branchOf } = {}) {
  const ls = store();
  if (!ls) throw new Error('这个浏览器不允许本地保存');
  if (!payload) throw new Error('没有内容可保存');
  const old = getHistory(id);
  const recId = old?.id || uid();
  const rec = {
    id: recId,
    title: String(title || old?.title || deriveTitle(payload)).slice(0, 120),
    createdAt: old?.created_at || now(),
    updatedAt: now(),
    branchOf: old?.branchOf || branchOf || '',
    payload: { ...payload, historyId: recId },
  };
  const key = itemKey(recId);
  const previous = ls.getItem(key);
  const list = readIndex().filter(it => it.id !== recId);
  list.unshift({ id: recId, title: rec.title, updated_at: rec.updatedAt });
  // 空间不足时保留所有已有版本，不用删除旧项目来换取写入空间。
  try {
    ls.setItem(key, JSON.stringify(rec));
    try { writeIndex(list); }
    catch (err) {
      if (previous === null) ls.removeItem(key);
      else ls.setItem(key, previous);
      throw err;
    }
  } catch {
    throw new Error('无法保存到本地，请检查浏览器存储空间');
  }
  return publicItem(rec);
}

export function branchHistory(id) {
  const source = getHistory(id);
  if (!source) throw new Error('这份记录已不存在');
  return saveHistory({ title: source.title, payload: source.payload, branchOf: source.id });
}

export function deleteHistory(id) {
  const ls = store();
  if (!ls || !id) return false;
  try {
    ls.removeItem(itemKey(String(id)));
    ls.removeItem('folio:custom:'+id);
    writeIndex(readIndex().filter(it => it.id !== String(id)));
    return true;
  } catch { return false; }
}

export function clearHistory() {
  const ls = store();
  if (!ls) return;
  for (const it of readIndex()) {
    try { ls.removeItem(itemKey(it.id)); ls.removeItem('folio:custom:'+it.id); } catch { /* 忽略 */ }
  }
  try { ls.removeItem(INDEX_KEY); } catch { /* 忽略 */ }
}

// Apply just the edited entry to an existing project. The archive owns the
// original row ID, exam choices and any marks outside that row.
export function saveVersionedEntry(id,source,kind,entry){
  const record=getHistory(id);
  if(!record || record.payload.source!==source || !entry?.versions)return;
  const p=record.payload, name={w:'words',p:'phrases',s:'sentences'}[kind];
  const rows=p[name]||[];
  const candidates=rows.filter(r=>kind==='w'?r.base===entry.base:r.text===entry.text);
  let row=candidates.length===1?candidates[0]:candidates.find(r=>kind==='s'?
    entry.sentenceKey!=null&&r.sentenceKey===entry.sentenceKey:entry.ctx&&r.ctx===entry.ctx);
  if(!row)return;
  if(kind==='w'){
    if(entry.senses){
      row.selectionWord??=entry.selectionWord||structuredClone(row);
    }else if(row.selectionWord)row=row.selectionWord;
    const prior=row.knowledge||[],before=row.items||[],after=entry.knowledge||[];
    if(!after.length&&!entry.senses)return;
    const indexes=after.map((v,i)=>{
      const index=prior.findIndex(s=>s.senseId===v.senseId);
      if(index>=0)return index;
      return prior.length?-1:before.indexOf(v.definition);
    });
    const prefix=row.uid+':s';
    if(row.uid && p.marks){
      const marked=new Set(p.marks);
      p.marks=p.marks.filter(k=>!k.startsWith(prefix));
      indexes.forEach((j,i)=>{if(j>=0&&marked.has(prefix+j))p.marks.push(prefix+i)});
    }
    row.on=indexes.map((j,i)=>j<0?after[i].isContextual:row.on?.[j]??j<2);
    if(row.on.length&&!row.on.some(Boolean))row.on[0]=true;
    row.items=after.map(v=>v.definition);
    for(const k of ['knowledge','gi','pos','abbr','occurrenceSenses','curated','contextSource','contextPending','removed'])row[k]=entry[k];
  }else{
    row.zh=entry.zh;
    row.contextSource=entry.contextSource;
    if(kind==='s')row.grammar=entry.grammar;
    else row.ctx=entry.ctx;
  }
  row.versions=entry.versions;
  saveHistory({id,title:record.title,payload:p});
}
