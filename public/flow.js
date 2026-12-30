// 流程模型：选词台 → 考查 → 清单。
//
// 两件事收在这里：
// 1. 「上一级」不是写死的层级，而是真实走过的路（trail）。每页加载时登记一次，
//    返回时沿原路退回并把路剪短，所以退两级就是退到上两级，不会在两页之间弹。
// 2. 选词台的草稿：选到哪、开了哪档、选了哪张考试词表，都按会话存一份，
//    从考查/清单退回来时原样还原。
import { readJSON, writeJSON, removeKey } from './lib/store.js';

export const STEPS = [
  { id: 'select', label: '选词', path: '/public/select.html' },
  { id: 'exam', label: '考查', path: '/public/exam.html' },
  { id: 'sheet', label: '清单', path: '/public/sheet.html' },
];
export const STEP = Object.fromEntries(STEPS.map((s) => [s.id, s]));

const TRAIL_KEY = 'folio:trail:v1';
const SELECT_DRAFT_KEY = 'folio:select-draft:v1';
const TRAIL_MAX = 12;

// 页面 → 步骤：按文件名判断，末尾带查询串也不影响
export function stepOf(pathname = location.pathname) {
  if (pathname.endsWith('/exam.html')) return 'exam';
  if (pathname.endsWith('/sheet.html')) return 'sheet';
  return 'select';
}

function readTrail() {
  const t = readJSON(sessionStorage, TRAIL_KEY, []);
  return Array.isArray(t) ? t.filter((e) => e && e.id) : [];
}
const saveTrail = (t) => writeJSON(sessionStorage, TRAIL_KEY, t.slice(-TRAIL_MAX));

// 每页进来登记一次。同一页连续登记不算新的一步（刷新不该多出一级）。
// 记地址时只留规范地址：?text= / ?showcase= 这类一次性参数不跟着退回，
// 否则「回到选词」会当成开新内容，草稿反而不还原。
export function visit(id = stepOf()) {
  const t = readTrail();
  const url = STEP[id] ? STEP[id].path : location.pathname;
  const last = t[t.length - 1];
  if (last && last.id === id) return t;
  t.push({ id, url });
  saveTrail(t);
  return t;
}

// 上一级 = 路里最近一个「不是当前这步」的步骤
export function backTarget(id = stepOf()) {
  const t = readTrail();
  for (let i = t.length - 1; i >= 0; i--) {
    if (t[i].id !== id) return { id: t[i].id, url: t[i].url, index: i };
  }
  return null;
}

// 退回去：把路剪到目标那一步，之后从那一页再退就是它自己的上一级
export function goBack(fallbackHref) {
  const t = backTarget();
  if (!t) {
    if (fallbackHref) location.href = fallbackHref;
    return;
  }
  saveTrail(readTrail().slice(0, t.index + 1));
  location.href = t.url;
}

// 固定跳转的返回链接（不是「上一级」，比如清单页永远能回选词台）：
// 按地址走，但把 trail 剪到目标那一步，免得来回点把路越堆越长。
export function mountFixed(el, href, label) {
  if (!el) return;
  if (href) el.href = href;
  if (label) el.textContent = '← ' + label;
  el.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
    e.preventDefault();
    const url = el.getAttribute('href');
    const id = stepOf(new URL(url, location.origin).pathname);
    const t = readTrail();
    for (let i = t.length - 1; i >= 0; i--) {
      if (t[i].id === id) { saveTrail(t.slice(0, i + 1)); break; }
    }
    location.href = url;
  });
}

// 页面上的「← 回到 X」：有来路按来路写，没有来路（直接打开链接）退回默认上一级
export function mountBack(el, fallback = { href: '/public/select.html', label: '选词台' }) {
  if (!el) return;
  const t = backTarget();
  if (t) {
    el.href = t.url;
    el.textContent = '← 回到' + (STEP[t.id] ? STEP[t.id].label : '上一级');
  } else {
    el.href = fallback.href;
    el.textContent = '← 回到' + fallback.label;
  }
  el.addEventListener('click', (e) => {
    // 新标签页 / 中键交给浏览器，别拦
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
    e.preventDefault();
    goBack(el.getAttribute('href'));
  });
}

// 步骤条：走过的可以回，没到过的要等数据齐了才点得动
function reachable() {
  const hasSheet = Boolean(readJSON(sessionStorage, 'sheet-v1'));
  const hasExam = Boolean(readJSON(sessionStorage, 'exam-v1'));
  return { select: true, exam: hasExam || hasSheet, sheet: hasSheet };
}

export function renderSteps(mount, id = stepOf()) {
  if (!mount) return;
  const can = reachable();
  mount.innerHTML = STEPS.map((s, i) => {
    const sep = i ? '<i aria-hidden="true">›</i>' : '';
    if (s.id === id) return sep + '<span class="step-cur" aria-current="page">' + s.label + '</span>';
    return sep + (can[s.id]
      ? '<a href="' + s.path + '">' + s.label + '</a>'
      : '<span class="step-off" aria-disabled="true">' + s.label + '</span>');
  }).join('');
}

// ---- 选词台草稿 ----
export function saveSelectDraft(draft) {
  return writeJSON(sessionStorage, SELECT_DRAFT_KEY, { v: 1, savedAt: Date.now(), ...draft });
}

export function loadSelectDraft() {
  const d = readJSON(sessionStorage, SELECT_DRAFT_KEY, null);
  return d && d.v === 1 && typeof d.text === 'string' && d.text ? d : null;
}

export function clearSelectDraft() {
  removeKey(sessionStorage, SELECT_DRAFT_KEY);
}

// 考查页首次存档及清单改名后，只回填对应选词草稿的归档信息，保留原选词状态。
export function syncDraftHistory(sheet, previousId = sheet.historyId) {
  const draft = loadSelectDraft();
  const p = draft?.payload;
  if (!p || !sheet.usageId || p.usageId !== sheet.usageId ||
      (p.historyId || '') !== (previousId || '')) return;
  p.historyId = sheet.historyId;
  if(sheet.printTitle)p.printTitle=sheet.printTitle;
  if ('note' in sheet) p.note=sheet.note;
  if ('custom' in sheet) p.custom=sheet.custom;
  saveSelectDraft(draft);
}

export function selectionKey(s){
  return JSON.stringify([s.freq,(s.words||[]).map(row=>row.selectionWord||row).map(w=>[w.base,w.gi,w.items,w.on,w.contextSource,w.pos,w.abbr,w.occurrenceSenses]),
    (s.phrases||[]).map(p=>[p.text,p.gap,p.zh]),(s.sentences||[]).map(x=>[x.text,x.sentenceKey,x.zh,x.versions?.entry?.cursor,x.versions?.entry?.versions.at(-1)?.time])]);
}

// Keep edits only for the same material and unchanged source entries. A selection
// change can renumber every row, so marks must follow the entry, never its index.
export function preserveExamEdits(previous, next) {
  if (!previous.usageId || previous.usageId!==next.usageId || previous.source!==next.source ||
      (previous.historyId||'')!==(next.historyId||'') || !previous.selection || !next.selection) return;
  let before,after;
  try { before=JSON.parse(previous.selection); after=JSON.parse(next.selection); } catch {return}
  if(![before,after].every(parts=>Array.isArray(parts) && [1,2,3].every(i=>Array.isArray(parts[i]))))return;
  const marks=new Map();
  for(const [key,value] of Object.entries(previous.marks||{})){
    if(!value)continue;
    const id=key.split(':')[0];
    if(!marks.has(id))marks.set(id,[]);
    marks.get(id).push(key.slice(id.length));
  }
  const generated=new Map();
  for(const key of Object.keys(next.marks)){
    const id=key.split(':')[0];
    if(!generated.has(id))generated.set(id,[]);
    generated.get(id).push(key);
  }
  const result={};
  const copy=(item,id)=>{
    for(const suffix of marks.get(item.uid)||[])result[id+suffix]=true;
  };
  for(const [i,name] of ['words','phrases','sentences'].entries()){
    const key=row=>JSON.stringify(i===0?[row.base,row.gi]:i===1?[row.text,row.gap]:[row.text,row.sentenceKey]);
    const sourceKey=entry=>JSON.stringify(Array.isArray(entry)?entry.slice(0,2):[entry,null]);
    const rows=new Map(previous[name].map(row=>[key(row),row]));
    // Changes to other occurrences refresh the saved map, not the current exam edits.
    const fingerprint=entry=>JSON.stringify(i===0 ? entry.slice(0,7) : entry);
    const oldKeys=new Map(before[i+1].map(entry=>{
      const k=sourceKey(entry);
      const prior=rows.get(k);
      const upgraded=i===0 && entry.length===5 && after[1][0]?.length>=7;
      return [k,fingerprint(upgraded?[...entry,prior?.pos||'',prior?.abbr||'']:entry)];
    }));
    const newKeys=new Map(after[i+1].map(entry=>[sourceKey(entry),fingerprint(entry)]));
    const retained=[];
    for(const row of next[name]){
      const k=key(row);
      const old=rows.get(k);
      if (oldKeys.has(k) && oldKeys.get(k)===newKeys.get(k)) {
        if(!old)continue; // deleted in the editor
        const kept=structuredClone(old);
        kept.uid=row.uid;
        if(i===0)Object.assign(kept,{band:row.band,freq:row.freq,via:row.via,depth:row.depth,occurrenceSenses:row.occurrenceSenses});
        if(i===0 && row.versions)Object.assign(kept,{versions:row.versions,knowledge:row.knowledge});
        retained.push(kept);
        copy(old,row.uid);
      } else {
        retained.push(row);
        for(const k of generated.get(row.uid)||[])result[k]=next.marks[k];
      }
    }
    const ids=new Set(retained.map(row=>row.uid));
    for(const old of previous[name]){
      if(oldKeys.has(key(old)) || newKeys.has(key(old)))continue;
      const added=structuredClone(old);
      while(ids.has(added.uid))added.uid+='-extra';
      ids.add(added.uid);
      retained.push(added);
      copy(old,added.uid);
    }
    next[name].splice(0,next[name].length,...retained);
  }
  next.marks=result;
  next.dir=previous.dir;
}

// Only propagate edits into the draft which produced this exam.
export function syncEntry(exam,item){
  const draft=loadSelectDraft(),p=draft?.payload;
  if(!p || !exam.usageId || p.usageId!==exam.usageId || p.source!==exam.source ||
    (p.historyId||'')!==(exam.historyId||'') || selectionKey(p)!==exam.selection)return;
  if(item.senses)return;
  const target=('grammar' in item?p.sentences:p.phrases)?.find(x=>x.text===item.text &&
    (item.sentenceKey==null||x.sentenceKey===item.sentenceKey));
  if(!target)return;
  Object.assign(target,{zh:item.zh,grammar:item.grammar,contextSource:item.contextSource});
  target.versions=item.versions;
  if(saveSelectDraft(draft))exam.selection=selectionKey(p);
}
