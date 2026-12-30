import {hydrate,editPos,pushVersion,moveVersion} from './vocabulary.js';
import {confirmSelection,revoke,approved} from './approval.js';
import {updateLight} from './ambient.js';
import {normalizePos} from '../src/word-pos.js';
import { preparePhrase, preparePhrases, phraseSnapshot, resolvePhrases } from '/src/phrase-context.js';
import { clearRow, defaultRow, distribute, editSenses, toggleBlank, toggleRange, toggleSense } from '/src/exam-model.js';
import { mountTokenMeter } from './token-meter.js';
import { notify } from './notice.js';
import { todayTitle } from './sheet-settings.js';
import { generalSource, gaokaoSource } from './freq-sources.js';
import { buildFreqLevels } from '/src/freq-level.js';
import { createDict } from '/src/dict.js';
import { createReview } from './context-review.js';
import { tokenizeDocument, tokenizeSentence } from '/src/tokenizer.js';
import { pickSentenceBlanks } from '/src/blanks.js';
import { callAi, isByok } from './ai-config.js';
import { saveHistory } from './local-history.js';
import { esc, readJSON } from './lib/store.js';
import { visit, syncDraftHistory, loadSelectDraft, saveSelectDraft } from './flow.js';
import { mountHistoryDrawer } from './history-drawer.js';
import { mountPageNav } from './pagenav.js';
import { mountActionDock } from './action-dock.js';
import {mountCustom,scopedSections} from './custom.js';
import {mountReadingSize} from './reading.js';
import {saveVersionedEntry} from './local-history.js';
import {commonLines} from '../src/context-sense.js';
import {collect,curate} from './vocabulary.js';
import {syncEntry,selectionKey,preserveExamEdits} from './flow.js';

export function mount(view) {
const $ = view.get;
// 考查编辑器：每行独立切换收录、留空和文本编辑。
// 这份内容与选词台互相独立：这里改的是副本，存 sessionStorage 的 exam-v1；
// 只有点「生成清单」时才把它写回 sheet-v1，交给 sheet.html 排版。

const historyDrawer = view.drawer = mountHistoryDrawer({
  // 这一页的内容在生成清单时就落库了，新建只需回选词台，不用再问「保留吗」
  keepCopy: false,
  onCreate() {
    location.href = '/public/select.html?new=1';
  },
  onPick(item) {
    if (item && item.id) location.href = '/public/select.html?hist=' + encodeURIComponent(item.id);
  },
});

const EXAM_KEY = 'exam-v1';
const SHEET_KEY = 'sheet-v1';
const PC = { n: 'n', v: 'v', adj: 'adj', adv: 'adv', pron: 'pron', det: 'other', prep: 'other', conj: 'other', num: 'other', aux: 'other', modal: 'other', rel: 'other', interj: 'other' };
const pcOf = (p) => PC[p] || 'x';
const levels = { base: 0, low: 1, mid: 2, high: 3, out: 4 };
function frequency(w) {
  const level = levels[w.band];
  const value = w.freq?.count ? w.freq.count + ' 次' : w.freq?.zipf ? 'Zipf ' + w.freq.zipf
    : level === 4 ? (exam.freq === 'general' ? '未收录' : '0 次') : '';
  const label = [Number.isInteger(level) ? 'L' + level : '', value].filter(Boolean).join(' · ');
  return '<span class="frequency">' + esc(label) + '</span>';
}

// 改名或手工加词时按当前来源重新查表，不沿用旧词的频次。
let lookup;
async function refreshFrequency(w) {
  const word = w.base.trim();
  w.freq = w.band = null;
  const display = () => {
    const el = paper.querySelector('[data-uid="' + CSS.escape(w.uid) + '"] .frequency');
    if (el) el.outerHTML = frequency(w);
    save();
  };
  display();
  if (!word) return;
  const general = exam.freq === 'general';
  try {
    lookup ||= fetch('/src/data/' + (general ? 'zipf' : 'exam-freq') + '.json')
      .then(res => res.json()).then(data => general ? generalSource({ dict: createDict({ zipf: data }) })
        : gaokaoSource({ freq: data.words, levels: buildFreqLevels(data.words) }));
    const source = await lookup;
    if (w.base.trim() !== word) return;
    w.freq = source.freqOf(word);
    w.band = source.band(word);
    display();
  } catch { lookup = null; notify('词频表暂时不可用'); }
}

let exam = load();
updateLight(exam.words);
exam.custom=readJSON(localStorage,'folio:custom:'+(exam.historyId||exam.usageId||exam.createdAt),exam.custom||[]);
exam.custom=scopedSections(exam.custom);
preparePhrases(exam);
historyDrawer.setCurrent(exam.historyId);
view.leave = () => { stopDrag(); finish(); };
view.takeEdits = () => exam;
view.stale = () => {
  const saved=readJSON(sessionStorage,EXAM_KEY);
  return !saved || saved.usageId!==exam.usageId || saved.historyId!==exam.historyId ||
    saved.knowledgeRevision!==exam.knowledgeRevision || saved.selection!==exam.selection || saved.createdAt!==exam.createdAt;
};
view.resume = () => {
  updateLight(exam.words);
  restoreMeta();
  paintAi();
  if(!fillingAi && exam.words.some(needsSense))queueAiFill();
  if(pendingRender){pendingRender=false;render()}
};
view.listen(window,'pageshow', e => { if(e.persisted)restoreMeta(); });
function restoreMeta() {
  const saved = readJSON(sessionStorage, EXAM_KEY);
  if (saved && saved.createdAt === exam.createdAt && saved.historyId === exam.historyId) {
    exam.printTitle = saved.printTitle; exam.note=saved.note;
  }
}
exam.usageId = mountTokenMeter()(exam.usageId);
let active = null;

// ---------- 数据 ----------
function blank() {
  return { v: 1, createdAt: new Date().toISOString(), source: '', dir: 'random', freq: 'gaokao', words: [], phrases: [], sentences: [], marks: {} };
}

function fromSheet(s) {
  const out = blank();
  out.createdAt = s.createdAt || out.createdAt;
  out.usageId = s.usageId;
  out.source = s.source || '';
  out.sourceStyles = s.sourceStyles;
  out.printTitle = s.printTitle;
  out.selection=selectionKey(s);
  out.note = s.note || '';
  out.custom = s.custom || [];
  out.historyId = s.historyId;
  out.freq = s.freq || 'gaokao';
  out.words = (s.words || []).map((w, i) => ({
    uid: w.uid || 'w' + i, selectionWord:w.selectionWord, curated:w.curated,knowledge:w.knowledge,removed:w.removed,versions:w.versions,occurrenceIds:w.occurrenceIds, gi: w.gi, occurrenceSenses:w.occurrenceSenses, contextSource: w.contextSource, contextPending:w.contextPending,
    base: w.base || '',
    pos: w.pos || '',
    abbr: w.abbr || '',
    // 默认印前两条；选词台那边如果已经带了 on 标记就照它来
    senses: (w.items || []).map((x, i) => ({ t: String(x), on: Array.isArray(w.on) ? w.on[i] !== false : i < 2 })),
    ai: Boolean(w.ai),
    depth: w.depth || 0,
    via: w.via ? { rel: w.via.rel, from: w.via.from } : null,
    // 保留档位供考查和句子挖空使用
    band: w.band || null,
    // 考试标签与真题频次也原样带过去，纸面以后要印时不用再查词库
    tags: Array.isArray(w.tags) ? w.tags : [],
    freq: w.freq || null,
  }));
  out.words = sortWords(out.words);
  if(Array.isArray(s.marks)){
    out.mergedExam=true;out.marks=Object.fromEntries(s.marks.map(m=>[m,true]));out.dir=s.dir||'random';
  }
  out.phrases = (s.phrases || []).map((p, i) => ({ uid: p.uid || 'p' + i, versions:p.versions,gap: p.gap, ctx: p.ctx, contextSource: p.contextSource, ai: p.ai, text: p.text || '', zh: p.zh || '' }));
  out.sentences = (s.sentences || []).map((x, i) => ({ uid: x.uid || 's' + i, versions:x.versions,contextSource:x.contextSource,sentenceKey:x.sentenceKey,text: x.text || '', zh: x.zh || '', grammar: x.grammar || null }));
  return out;
}

// 旧版本的 senses 是纯字符串数组，读进来先升成 { t, on }，否则页面会整片空白
function migrate(o) {
  for (const w of o.words || []) {
    w.senses = (w.senses || []).map((s, i) => (typeof s === 'string'
      ? { t: s, on: i < 2 }
      : { t: String(s.t || ''), on: s.on !== false }));
  }
  return o;
}

function load() {
  // 先认上次编辑的副本；没有副本才从选词台那份清单重建
  const o = readJSON(sessionStorage, EXAM_KEY, null);
  const s = readJSON(sessionStorage, SHEET_KEY, null);
  if (o && Array.isArray(o.words)) {
    // 旧版只在生成后的清单中保存编号。
    if (!o.historyId && s?.historyId && s.createdAt === o.createdAt && s.source === o.source) {
      o.historyId = s.historyId;
    }
    return migrate(o);
  }
  if(s)return fromSheet(s);
  const pending=readJSON(localStorage,'folio:custom-recovery');
  return pending?.custom?.length?migrate(pending):blank();
}

const config=()=>JSON.stringify([exam.words,exam.phrases,exam.sentences,exam.marks,exam.custom,exam.dir]);
let previousConfig;
function save() {
  if(view.signal.aborted)return;
  if(!view.active){
    if(view.stale())return;
    restoreMeta();
  }
  const next=config();
  if(previousConfig && next!==previousConfig && view.active){
    revoke();
  }
  previousConfig=next;
  if(view.active)updateLight(exam.words);
  try { sessionStorage.setItem(EXAM_KEY, JSON.stringify(exam)); } catch { notify('草稿保存失败，请检查设备空间'); }
}

// ---------- AI 补全 ----------
// 进页面就把缺的补齐：没释义的词、没中文的短语、没分析/没译文的句子。
// 补完只重绘不影响正在输入——有焦点在纸上就等它离开再画。
const AI = { configured: null, busy: 0 };
let fillTimer = 0;
let pendingRender = false,renderFrame=0;


async function aiCheck() {
  if (isByok()) { AI.configured = true; paintAi(); return; }
  try {
    const res = await fetch('/api/ai/status');
    const j = await res.json();
    AI.configured = Boolean(j && j.configured && j.login !== false);
  } catch { AI.configured = false; }
  paintAi();
}

function paintAi() {
  if(!view.active)return;
  document.body.classList.toggle('ai-busy',AI.busy>0);
  const el = $('ai-status');
  if (!el) return;
  el.textContent = AI.configured === false ? 'AI 未配置' : AI.busy > 0 ? 'AI 补全中…' : '';
}

function renderIfIdle() {
  if (drag || active?.mode === 'edit') { pendingRender = true; return; }
  if(!renderFrame)renderFrame=requestAnimationFrame(()=>{
    renderFrame=0;
    if(drag||active?.mode==='edit'){pendingRender=true;return}
    render();
  });
}

// 新增和改名的词也要回到原文定位。仅在需要时读取词库。
let sourceDoc, fillingWords;
const needsSense = w=>!(w.curated && !w.senses.length) && w.base.trim() && (w.contextPending || !w.senses.some(s=>s.t.trim()));
async function reviewNewWords() {
  if (fillingWords) return fillingWords;
  if (!exam.source || !exam.words.some(needsSense)) return;
  fillingWords = (async()=>{
    sourceDoc ||= Promise.all(['gk','lemma','words'].map(async key=>
      [key,await (await fetch('/src/data/'+key+'.json')).json()]
    )).then(entries=>createDict(Object.fromEntries(entries))).catch(()=>null)
      .then(dict=>({dict,doc:tokenizeDocument(exam.source,{dict})}));
    const {doc,dict} = await sourceDoc;
    const targets = exam.words.filter(needsSense).map(item=>{
      const base = item.base.trim().toLowerCase();
      const t = doc.tokens.find(t=>t.kind==='word' && (t.base===base || t.text.toLowerCase()===base));
      const target=doc.tokens[item.gi]?.base===base?doc.tokens[item.gi]:t;
      return target && {item,base,gi:target.gi,gis:[target.gi]};
    }).filter(Boolean);
    if (!targets.length) return;
    const current = w=>exam.words.includes(w.item) && w.base===w.item.base.trim().toLowerCase() && needsSense(w.item);
    const review = createReview({doc,dict,selected:()=>targets.filter(current),available:()=>AI.configured,changed:()=>{}});
    try {
      await review.flush();
      let updated = false;
      for (const w of targets.filter(current)) {
        const sense = review.local(w);
        if (!sense) continue;
        const knowledge=collect({...w.item,gi:w.gi,gis:w.item.occurrenceIds||[w.gi]},sense,commonLines(dict,w));
        Object.assign(w.item,{gi:w.gi,contextSource:sense.source,contextPending:false,knowledge,
          pos:sense.pos,abbr:sense.abbr,ai:sense.source==='ai',
          senses:knowledge.map((k,i)=>({t:k.definition,senseId:k.senseId,on:k.isContextual||i<2}))});
        defaultRow(w.item, exam.marks, w.item.direction);
        updated = true;
      }
      if (updated) { save(); renderIfIdle(); }
    } finally { review.dispose(); }
  })().finally(()=>{ fillingWords=null; });
  return fillingWords;
}

async function fillPhrases() {
  const missing = exam.phrases.filter(p => !p.zh.trim());
  await resolvePhrases(exam.phrases, AI.configured ? callAi : null);
  for (const p of missing) {
    if (exam.phrases.includes(p) && p.zh && !hasPartial(p)) defaultRow(p, exam.marks, p.direction);
  }
  return true;
}

async function fillGrammar(s) {
  const sentence = s.text;
  const j = await callAi({ task: 'grammar', sentence });
  if (!j.data || s.text !== sentence || s.grammar || !exam.sentences.includes(s)) return false;
  s.grammar = j.data;
  return true;
}

async function fillTrans(s) {
  const sentence = s.text;
  const j = await callAi({ task: 'translate', sentences: [sentence] });
  const it = (j.items || [])[0];
  if (!it || !it.zh) return false;
  if (s.text !== sentence || s.zh.trim() || !exam.sentences.includes(s)) return false;
  s.zh = it.zh;
  return true;
}

view.signal.addEventListener('abort',()=>clearTimeout(fillTimer));
function queueAiFill(delay = 500) {
  if(view.signal.aborted || !view.active)return;
  clearTimeout(fillTimer);
  fillTimer = setTimeout(aiFill, delay);
}

async function aiFill() {
  if(!view.active)return;
  if(fillingAi){queueAiFill(800);return fillingAi}
  fillingAi=fillAll().finally(()=>{fillingAi=null});
  return fillingAi;
}
let fillingAi;
async function fillAll(){
  if(view.active && AI.configured && exam.words.some(needsSense))document.body.classList.add('ai-busy');
  if (!AI.configured) {
    await reviewNewWords();
    if (exam.phrases.some(p => !p.zh)) { await fillPhrases(); save(); renderIfIdle(); }
    return;
  }
  const todo = [];
  if (exam.words.some(needsSense)) todo.push(reviewNewWords);
  if (exam.phrases.some(p => p.ctx && !p.checked && !['manual', 'ai'].includes(p.contextSource))) todo.push(fillPhrases);
  for (const s of exam.sentences) {
    if (!s.text.trim()) continue;
    if (!s.grammar) todo.push(() => fillGrammar(s));
    if (!s.zh.trim()) todo.push(() => fillTrans(s));
  }
  if (!todo.length) return;
  AI.busy += todo.length;
  paintAi();
  await Promise.all(todo.map(async (fn) => {
    try {
      const done = await fn();
      if (done) { save(); renderIfIdle(); }
    } catch (err) {
      console.warn('AI 补全失败：', err);
    } finally {
      AI.busy -= 1;
      paintAi();
    }
  }));
}

// 与清单页同一套顺序：根词在前，由它延伸出来的词紧随其后
function sortWords(words) {
  const byBase = new Map(words.map((w) => [w.base, w]));
  const kids = new Map();
  const roots = [];
  for (const w of words) {
    const from = w.via && byBase.has(w.via.from) ? w.via.from : null;
    if (!from) { roots.push(w); continue; }
    if (!kids.has(from)) kids.set(from, []);
    kids.get(from).push(w);
  }
  const out = [];
  const seen = new Set();
  const walk = (w) => {
    if (!w || seen.has(w.uid)) return;
    seen.add(w.uid);
    out.push(w);
    for (const k of kids.get(w.base) || []) walk(k);
  };
  for (const r of roots) walk(r);
  for (const w of words) walk(w);
  return out;
}

function tokensOf(s) {
  try { return tokenizeSentence(s.text, 0, s.text.length); } catch { return []; }
}
// 词 -> 档位（Level 0–4），句子默认留空时按档位挑「最该考的几个词」
function bandOfBase(base) {
  const b = String(base || '').toLowerCase();
  for (const w of exam.words) {
    if (String(w.base || '').toLowerCase() === b) return w.band || null;
  }
  return null;
}

function recommendations(s) {
  const picks = pickSentenceBlanks(tokensOf(s), { bandOf: bandOfBase, wantFunc: true });
  return Array.from(picks, i => s.uid + ':w' + i);
}

function defaultSentenceMarks(s, marks) {
  const keys = recommendations(s);
  s.recommended = keys.length > 0;
  marks[s.uid] = true;
  for (const key of keys) marks[key] = true;
}

function wordTitle(item, on) {
  if (item.recommended) return '首次选词会替换本句的自动推荐';
  return on ? '取消留空' : '默写留空';
}

function findUid(uid) {
  return exam.words.find((w) => w.uid === uid) || exam.phrases.find((p) => p.uid === uid) ||
    exam.sentences.find((s) => s.uid === uid) || null;
}

function hasPartial(item) {
  return Object.keys(exam.marks).some(k => k.startsWith(item.uid + ':w'));
}

function wordButtons(s) {
  const toks = tokensOf(s);
  let body = '';
  let last = 0;
  toks.forEach((t, i) => {
    body += esc(String(s.text.slice(last, t.start)));
    last = t.end;
    if (t.kind === 'word') {
      const key = s.uid + ':w' + i;
      const on = Boolean(exam.marks[key]);
      body += '<button class="unit wunit' + (on ? ' on' : '') + '" data-unit="' + esc(key) + '" ' +
        'aria-pressed="' + on + '" title="' + wordTitle(s, on) + '">' + esc(t.text) + '</button>';
    } else {
      body += esc(t.text);
    }
  });
  body += esc(String(s.text.slice(last)));
  return body;
}

function rowSent(s) {
  if (editing(s)) return editor(s);
  const body = wordButtons(s);
  const whole = Boolean(exam.marks[s.uid]);
  return '<div class="sent-mark" data-uid="' + esc(s.uid) + '">' +
    '<div class="version-row">'+versionButtons(s)+'</div>'+tools(s, true) + '<div class="sent-line">' + body + '</div>' +
    '<div class="sent-foot">' +
    '<button class="unit sent-whole' + (whole ? ' on' : '') + '" data-unit="' + esc(s.uid) + '" aria-pressed="' + whole + '" ' +
    'title="' + (whole ? '这句进默写清单，点一下整句撤掉' : '点一下把这句放进默写清单') + '">考查此句</button>' +
    '<span class="pick-source" title="第一次点选或划选会替换本句推荐">' + (s.recommended ? '自动推荐' : '手动选词') + '</span>' +
    (s.zh ? '<span class="zh">' + esc(s.zh) + '</span>' : '<span class="pending translation">译文生成中</span>') +
    '</div></div>';
}

function alignKnowledge(item){
  hydrate(item);
  if(!item.knowledge.length)return;
  const primary=item.knowledge.find(s=>s.occurrenceIds.includes(item.gi))||item.knowledge[0];
  item.pos=primary.pos;
  if(normalizePos(item.abbr)!==item.pos)item.abbr=item.pos?item.pos+'.':'';
}
function setRows(item,rows){
  const old=item.senses, marked=new Set(old.filter((s,i)=>exam.marks[item.uid+':s'+i]).map(s=>s.senseId));
  const english=exam.marks[item.uid+':en'];
  const removed=item.knowledge.filter(s=>!rows.some(r=>r.senseId===s.senseId));
  item.removed=[...new Set([...(item.removed||[]),...removed.map(s=>JSON.stringify([s.pos,s.definition]))])];
  clearRow(item,exam.marks);
  item.senses=rows.map((r,i)=>{
    if(marked.has(r.senseId))exam.marks[item.uid+':s'+i]=true;
    return {t:r.definition,senseId:r.senseId,on:old.find(s=>s.senseId===r.senseId)?.on??true};
  });
  if(!rows.length){
    item.knowledge=[];item.occurrenceSenses={};item.pos='';item.abbr='';
    item.contextSource='manual';item.contextPending=false;
    return;
  }
  if(!item.senses.some(s=>s.on))item.senses[0].on=true;
  if(english)exam.marks[item.uid+':en']=true;
  if(!english&&!rows.some(s=>marked.has(s.senseId)))defaultRow(item,exam.marks,item.direction);
  item.knowledge=rows;
  item.occurrenceSenses={};
  for(const r of rows)for(const gi of r.occurrenceIds)item.occurrenceSenses[gi]={items:[r.definition],pos:r.pos,abbr:r.pos+'.',source:r.source};
  item.contextPending=false;item.contextSource='manual';alignKnowledge(item);
}
const versionSlot=item=>item.senses?String(item.gi??'related'):'entry';
function copyData(item){
  if(!item.senses)return {zh:item.zh,grammar:item.grammar,source:item.contextSource};
  return {items:item.senses.map(s=>s.t),pos:item.pos,abbr:item.abbr,knowledge:item.knowledge,source:item.contextSource};
}
function syncVersion(item){
  if(item.senses){
    if(!item.selectionWord){
      const source=loadSelectDraft()?.payload;
      if(source?.usageId===exam.usageId && source.source===exam.source){
        const row=source.words?.find(w=>w.base===item.base);
        if(row)item.selectionWord=row.selectionWord||row;
      }
    }
  }else syncEntry(exam,item);
  if(!exam.historyId)return;
  try{saveVersionedEntry(exam.historyId,exam.source,item.senses?'w':'grammar' in item?'s':'p',item)}
  catch{notify('版本历史未保存，请检查本地存储空间')}
}
function rememberEdit(item,before){
  const store=item.versions??={},slot=versionSlot(item);
  if(JSON.stringify(before)===JSON.stringify(copyData(item)))return;
  if(item.senses)curate(item);
  const next=copyData(item);
  if(JSON.stringify(before)!==JSON.stringify(next))store[slot]=pushVersion(store[slot],before,next,'manual');
  syncVersion(item);
}
function versionButtons(item){
  const h=item.versions?.[versionSlot(item)];
  return [-1,1].map(d=>'<button type="button" data-history="'+d+'" title="'+(d<0?'回退释义':'恢复释义')+'" '+(h?.versions[h.cursor+d]?'':'disabled')+'>'+(d<0?'↶':'↷')+'</button>').join('');
}
function editKnowledge(item,pos){
  editPos(item,pos,rows=>{
    const before=structuredClone(copyData(item));
    if(JSON.stringify(item.knowledge)===JSON.stringify(rows))return;
    setRows(item,rows);rememberEdit(item,before);
    save();render();
  });
}
const paper = document.querySelector('.paper');
const editing = item => active?.uid === item.uid && active.mode === 'edit';
const marking = item => active?.uid === item.uid && active.mode === 'mark';
const rowOf = uid => paper.querySelector('[data-uid="' + CSS.escape(uid) + '"]');
const lists = { w: exam.words, p: exam.phrases, s: exam.sentences };

function tools(item, sentence = false) {
  const icon = (mode, label, svg, pressed) =>
    `<button data-mode="${mode}" aria-pressed="${pressed}" title="${label}" aria-label="${label}"><svg viewBox="0 0 20 20" aria-hidden="true">${svg}</svg></button>`;
  return '<div class="tools">' +
    (!item.senses && editing(item) ? icon('delete', '删除本条', '<path d="M4 5h12M8 3h4M6 5l1 12h6l1-12M9 8v6m2-6v6"/>', false) : '') +
    (sentence ? '' : icon('mark', marking(item) ? '完成留空' : '调整留空', '<rect x="2" y="4" width="16" height="12" rx="4" stroke-dasharray="2 2"/>', marking(item))) +
    icon('edit', editing(item) ? '完成编辑' : '编辑内容', editing(item) ? '<path d="M3 10l5 5 9-10"/>' : '<path d="M3 17l1-5L14 2l4 4L8 16zM12 4l4 4"/>', editing(item)) +
    (item.senses ? `<button type="button" data-mode="delete" title="删除单词" aria-label="删除单词 ${esc(item.base)}"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15"/></svg></button>` : '') +
    '</div>';
}

function editor(item) {
  const word = !!item.senses;
  const sentence = 'grammar' in item;
  const field = (cls, label, value) => `<input class="${cls}" aria-label="${label}" placeholder="${label}" value="${esc(value)}">`;
  const text = (cls, label, value) => `<textarea rows="2" class="${cls}" aria-label="${label}" placeholder="${label}">${esc(value)}</textarea>`;
  return `<div class="row editing" data-uid="${esc(item.uid)}">
    ${sentence ? text('en', '句子', item.text) : field('en', word ? '单词' : '短语', word ? item.base : item.text)}
    ${word ? field('pos', '词性', item.abbr) : ''}
    ${tools(item, sentence)}
    ${word ? text('zh', '义项用分号隔开', item.senses.map(s => s.t).join('；')) : text('zh', '译文', item.zh)}
  </div>`;
}

function rowTerm(item) {
  if (editing(item)) return editor(item);
  const mark = marking(item);
  const word = !!item.senses;
  function unit(part, value, included = true, context = false) {
    const key = item.uid + ':' + part;
    const on = !!exam.marks[key];
    const sense = part.startsWith('s');
    const title = mark ? (!included ? '退出留空模式后点击收录' : on ? '取消留空' : '默写留空')
      : sense ? (included ? '取消收录' : '收录此义项') : '点击右侧虚线框图标调整留空';
    const cls = ['unit', part === 'en' ? 'en' : '', on ? 'on' : '', included ? '' : 'muted', context ? 'contextual' : ''].join(' ');
    const content = esc(value);
    if (!mark && !sense) return `<span class="${cls}" title="${title}">${content}</span>`;
    return `<button class="${cls}" data-unit="${esc(key)}" title="${title}" aria-pressed="${mark ? on : included}">${content}</button>`;
  }
  const groups=new Map();
  if(word)item.knowledge.forEach((k,i)=>{
    if(!groups.has(k.pos))groups.set(k.pos,[]);
    groups.get(k.pos).push(i);
  });
  const senses=word?[...groups].map(([pos,indexes])=>{
    const label=pos?pos+'.':'词性';
    const terms=indexes.sort((a,b)=>Number(item.knowledge[b].isContextual)-Number(item.knowledge[a].isContextual))
      .map(i=>unit('s'+i,item.senses[i].t,item.senses[i].on,item.knowledge[i].isContextual)).join('');
    return '<div class="pos-line"><button type="button" class="pos manage-word pc-'+pcOf(pos)+'" data-pos-edit="'+esc(pos||'')+'" title="编辑这一词性和义项">'+esc(label)+'</button><div class="pos-terms">'+terms+'</div></div>';
  }).join(''):item.zh && unit('zh', item.zh);
  return `<div class="row ${mark ? 'marking' : ''}" data-uid="${esc(item.uid)}">
    <div class="en-wrap">${word ? unit('en', item.base) + frequency(item)
      : `<div class="phrase-line ${exam.marks[item.uid + ':en'] ? 'whole' : ''}">${wordButtons(item)}</div>`}</div>
    ${tools(item)}
    <div class="senses${item.contextPending || !word && !item.zh?' awaiting':''}">${!word && mark ? unit('en', '整条英文') : ''}${senses || (word?'':'<span class="muted">待补释义</span>')}</div>
    <div class="version-row">${word?'<button type="button" class="add-pos" aria-label="添加词性和义项">＋ 添加词性</button>':''}${versionButtons(item)}</div>
  </div>`;
}

function stats() {
  for (const [kind, list] of Object.entries(lists)) $('pop-' + kind).textContent = list.length;
  $('pick').textContent = Object.values(exam.marks).filter(Boolean).length + ' 处';
}
function render() {
  if(!view.active){pendingRender=true;return}
  exam.words.forEach(alignKnowledge);
  stats();
  $('empty').hidden = !!(exam.words.length + exam.phrases.length + exam.sentences.length + exam.custom.length);
  paper.querySelectorAll('[data-dir]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.dir === exam.dir)));
  for (const [kind, title, label] of [['w','Words','词'], ['p','Phrases','短语'], ['s','Sentences','句子']]) {
    const list = lists[kind];
    $('sec-' + kind).innerHTML = `<div class="sec-head">${title}<span class="n">${list.length}</span></div>` +
      list.map(kind === 's' ? rowSent : rowTerm).join('') + `<button class="add" data-add="${kind}">+ 加一个${label}</button>`;
  }
}
function redraw(item) {
  if(item.senses)alignKnowledge(item);
  const row = rowOf(item.uid);
  if (row) row.outerHTML = exam.sentences.includes(item) ? rowSent(item) : rowTerm(item);
  stats();
}

// Only a POS edit of the same source occurrence may flow back to the reader.
function commit(item) {
  const before=structuredClone(copyData(item));
  const row = rowOf(item.uid);
  const en = row.querySelector('.en').value.trim();
  const zhInput = row.querySelector('.zh');
  const zh = zhInput.value.trim();
  if (item.senses) {
    const changed = en !== item.base;
    const edited = zh !== zhInput.defaultValue.trim();
    const abbr = row.querySelector('.pos').value.trim();
    if (changed) {
      for (const w of exam.words) if (w.via?.from === item.base) w.via.from = en;
      item.base = en;
      item.pos = '';
      item.senses = [];
      delete item.gi;
      delete item.occurrenceSenses;delete item.versions;item.knowledge=[];
      delete item.contextSource;
      refreshFrequency(item);
    }
    if (changed || edited) {
      editSenses(item, exam.marks, edited ? zh : '');
      item.ai = false;
      item.contextPending = !item.senses.length;
      item.contextSource = item.contextPending ? null : 'manual';
    }
    const previousAbbr=item.abbr;
    item.abbr = changed && abbr === previousAbbr ? '' : abbr;
    if(item.abbr!==previousAbbr){
      item.pos=normalizePos(item.abbr);
      if(item.senses.length)item.contextSource='manual';
      if(!changed){
        for(const k of item.knowledge||[])if(k.pos===normalizePos(previousAbbr)){k.pos=item.pos;k.updatedAt=Date.now();k.source='manual'}

      }
    }
  } else {
    const changed = en !== item.text;
    if (changed) delete item.gap;
    const hadZh = !!item.zh;
    if (zh || zhInput.defaultValue) item.zh = zh;
    item.text = en;
    if ('grammar' in item) {
      if (changed) {
        item.grammar = null;
        clearRow(item, exam.marks);
        defaultSentenceMarks(item, exam.marks);
      }
    } else {
      const edited = zh !== zhInput.defaultValue.trim();
      if (changed || edited) {
        item.checked = false;
        item.ai = false;
        item.zh = edited ? zh : '';
        item.contextSource = item.zh ? 'manual' : '';
        if (changed) preparePhrase(tokenizeDocument(exam.source || ''), item);
      }
      if (changed || (hadZh !== !!item.zh && !hasPartial(item))) defaultRow(item, exam.marks, item.direction);
    }
  }
  if(item.senses)alignKnowledge(item);
  rememberEdit(item,before);
  queueAiFill();
}

function removeItem(item) {
  const list = Object.values(lists).find(l => l.includes(item));
  list.splice(list.indexOf(item), 1);
  if (item.senses) for (const w of exam.words) if (w.via?.from === item.base) w.via = null;
  clearRow(item, exam.marks);
}

function finish(cancel = false) {
  if (!active) return;
  const item = findUid(active.uid);
  const wasNew = active.fresh;
  if (editing(item) && !cancel) {
    const input = rowOf(item.uid).querySelector('.en');
    if (!wasNew && !input.value.trim()) input.value = item.base || item.text;
    commit(item);
  }
  active = null;
  if (wasNew && (cancel || !(item.base || item.text))) {
    removeItem(item);
    render();
  } else if (pendingRender) {
    pendingRender = false;
    render();
  } else redraw(item);
  save();
}
function activate(item, mode, fresh = false) {
  active = { uid: item.uid, mode, fresh };
  redraw(item);
  if (mode === 'edit') rowOf(item.uid).querySelector(fresh ? '.en' : '.zh').focus();
}

paper.addEventListener('keydown', e => {
  if (drag && e.key === 'Escape') { stopDrag(); return; }
  if (!active || e.isComposing) return;
  if (e.key === 'Escape' || (e.key === 'Enter' && e.target.matches('input,textarea') && !e.shiftKey)) {
    e.preventDefault();
    finish(e.key === 'Escape');
  }
});
view.listen(window,'pagehide', () => finish());
// 使用与选词台相同的手势阈值。按词按钮的文档顺序取范围，跳过标点并支持反向跨行。
let drag = null;
let skipClick = false;
function preview(last) {
  const { words, first } = drag;
  drag.last = last;
  drag.range = words.slice(Math.min(first,last), Math.max(first,last) + 1);
  const replacing = findUid(drag.row.dataset.uid).recommended;
  drag.row.classList.toggle('replacing', !!replacing);
  const removing = !replacing && drag.range.every(btn => exam.marks[btn.dataset.unit]);
  words.forEach((btn,i) => {
    const inside = i >= Math.min(first,last) && i <= Math.max(first,last);
    btn.classList.toggle('preview-add', inside && !removing);
    btn.classList.toggle('preview-remove', inside && removing);
  });
}

function stopDrag(commit = false) {
  if (!drag) return;
  const current = drag;
  drag = null;
  clearTimeout(current.timer);
  current.row.classList.remove('replacing');
  for (const btn of current.words) btn.classList.remove('preview-add','preview-remove');
  if (current.start.hasPointerCapture(current.id)) current.start.releasePointerCapture(current.id);
  if (current.range) skipClick = true;
  if (commit && current.range) {
    const item = findUid(current.row.dataset.uid);
    finishOther(item, current.row);
    changeRange(item, current.start, current.range.map(btn => btn.dataset.unit));
  }
  if (pendingRender && active?.mode !== 'edit') {
    pendingRender = false;
    render();
  }
}

paper.addEventListener('pointerdown', e => {
  if (drag) { stopDrag(); return; }
  skipClick = false;
  const start = e.target.closest('.wunit');
  if (!start || e.button !== 0 || !e.isPrimary) return;
  const row = start.closest('[data-uid]');
  const words = [...row.querySelectorAll('.wunit')];
  const first = words.indexOf(start);
  const touch = e.pointerType === 'touch';
  drag = { start, row, words, first, touch, id:e.pointerId, x:e.clientX, y:e.clientY };
  start.setPointerCapture(e.pointerId);
  if (touch) drag.timer = setTimeout(() => preview(first), 320);
});
paper.addEventListener('pointermove', e => {
  if (!drag || drag.id !== e.pointerId) return;
  const dx = Math.abs(e.clientX - drag.x), dy = Math.abs(e.clientY - drag.y);
  if (!drag.range) {
    if (Math.max(dx,dy) < (drag.touch ? 8 : 4)) return;
    clearTimeout(drag.timer);
    if (drag.touch && dx <= dy * 1.15) { stopDrag(); return; }
    preview(drag.first);
  }
  const hit = document.elementFromPoint(e.clientX,e.clientY)?.closest('.wunit');
  const last = drag.words.indexOf(hit);
  if (last >= 0 && last !== drag.last) preview(last);
});
paper.addEventListener('touchmove', e => {
  if (drag?.range && e.cancelable) e.preventDefault();
}, {passive:false});
paper.addEventListener('contextmenu', e => {
  if (e.target.closest('.wunit')) e.preventDefault();
});
paper.addEventListener('pointerup', e => {
  if (drag?.id === e.pointerId) stopDrag(true);
});
for (const event of ['pointercancel','lostpointercapture']) {
  paper.addEventListener(event, e => { if (drag?.id === e.pointerId) stopDrag(); });
}
view.listen(window,'blur', () => stopDrag());

function finishOther(item, row) {
  if (!active || active.uid === item?.uid) return;
  const top = row?.getBoundingClientRect().top;
  finish();
  if (item) paper.scrollTop += rowOf(item.uid).getBoundingClientRect().top - top;
}

function changeRange(item, unit, keys) {
  const sent = unit.closest('.sent-mark');
  if (sent && keys[0] === item.uid) {
    if (exam.marks[item.uid]) delete exam.marks[item.uid];
    else exam.marks[item.uid] = true;
  } else toggleRange(item, exam.marks, keys);
  if (sent && sent.isConnected) {
    sent.querySelector('.pick-source').textContent = item.recommended ? '自动推荐' : '手动选词';
    sent.querySelectorAll('.unit').forEach(btn => {
      const on = !!exam.marks[btn.dataset.unit];
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
      btn.title = btn.dataset.unit === item.uid ? (on ? '取消考查此句' : '考查此句') : wordTitle(item, on);
    });
    stats();
  } else redraw(item);
  save();
}

paper.addEventListener('click', e => {
  if (skipClick && e.detail) { skipClick = false; return; }
  const row = e.target.closest('[data-uid]');
  const item = row && findUid(row.dataset.uid);
  const button = e.target.closest('button');
  const mode = button?.dataset.mode;
  finishOther(item, row);
  if (button?.dataset.dir) {
    distribute(exam, button.dataset.dir);
    save();
    render();
    return;
  }
  if (button?.dataset.add) {
    const kind = button.dataset.add;
    const uid = kind + Date.now();
    const entry = kind === 'w' ? { uid, base:'', abbr:'', pos:'', senses:[] }
      : { uid, text:'', zh:'', ...(kind === 's' ? {grammar:null} : {}) };
    if (kind !== 's') entry.direction = exam.dir === 'random' ? (Math.random() < .5 ? 'c2e' : 'e2c') : exam.dir;
    lists[kind].push(entry);
    render();
    activate(entry, 'edit', true);
    return;
  }
  if (!item) return;
  if(button?.matches('[data-pos-edit],.add-pos')){
    finish();editKnowledge(item,button.dataset.posEdit??null);return;
  }
  if(button?.dataset.history){
    const old=moveVersion(item.versions?.[versionSlot(item)],+button.dataset.history);
    if(!old)return;
    if(item.senses){
      if(Array.isArray(old.knowledge))setRows(item,old.knowledge);
      else {editSenses(item,exam.marks,old.items.join('；'));item.knowledge=[];item.pos=old.pos;item.abbr=old.abbr;alignKnowledge(item)}
    }else{item.zh=old.zh;item.grammar=old.grammar;item.contextSource=old.source}
    if(item.senses)curate(item);syncVersion(item);
    save();render();return;
  }
  if (mode === 'delete') {
    active = null;
    removeItem(item);
    save();
    render();
    return;
  }
  if (mode) {
    const closing = active?.mode === mode;
    finish();
    if (!closing && findUid(item.uid)) activate(item, mode);
    return;
  }
  const unit = e.target.closest('[data-unit]');
  if (!unit) return;
  const key = unit.dataset.unit;
  if (unit.matches('.wunit,.sent-whole')) {
    changeRange(item, unit, [key]);
    return;
  }
  if (marking(item)) {
    if (!item.senses && hasPartial(item)) clearRow(item, exam.marks);
    toggleBlank(item, exam.marks, key);
  } else if (!toggleSense(item, exam.marks, Number(key.split(':s')[1]))) notify('至少保留一个中文义项');
  redraw(item);
  save();
});

$('all').onclick = () => {
  finish();
  exam.marks = {};
  distribute(exam, exam.dir);
  for (const s of exam.sentences) defaultSentenceMarks(s, exam.marks);
  save();
  render();
};
$('none').onclick = () => {
  finish();
  exam.marks = {};
  for (const s of exam.sentences) s.recommended = false;
  save();
  render();
};

function payload() {
  const words = exam.words.filter((w) => w.base.trim()).map((w) => ({
    uid: w.uid, selectionWord:w.selectionWord, curated:w.curated,knowledge:w.knowledge,versions:w.versions,occurrenceIds:w.occurrenceIds,removed:w.removed,gi:w.gi, occurrenceSenses:w.occurrenceSenses, contextSource:w.contextSource, contextPending:w.contextPending, base: w.base.trim(), pos: w.pos, abbr: w.abbr.trim(),
    items: w.senses.map((s) => s.t), on: w.senses.map((s) => Boolean(s.on)),
    ai: w.ai, depth: w.depth, via: w.via, band: w.band || null,
    tags: Array.isArray(w.tags) ? w.tags : [], freq: w.freq || null,
  }));
  const marks = Object.keys(exam.marks).filter((k) => exam.marks[k]);
  return {
    v: 1, mergedExam: true, createdAt: exam.createdAt, custom:exam.custom, note:exam.note, usageId:exam.usageId, source: exam.source, sourceStyles:exam.sourceStyles, dir: exam.dir, freq: exam.freq || 'gaokao',
    words,
    phrases: exam.phrases.filter((p) => p.text.trim()).map((p) => ({ uid: p.uid, versions:p.versions,...phraseSnapshot(p) })),
    sentences: exam.sentences.filter((s) => s.text.trim()).map((s) => ({ uid: s.uid, versions:s.versions,contextSource:s.contextSource,sentenceKey:s.sentenceKey,text: s.text.trim(), zh: s.zh, grammar: s.grammar })),
    marks,
  };
}

async function generateSheet(){
  finish();
  if(approved() && sessionStorage.getItem(SHEET_KEY))return true;
  clearTimeout(fillTimer);
  if(fillingAi)await fillingAi;
  else if(exam.words.some(needsSense)||exam.phrases.some(p=>!p.zh))await Promise.all([reviewNewWords(),fillPhrases()]);
  if(!view.active)return false;
  save();
  const emptyWord=exam.words.find(w=>w.base.trim()&&!w.senses.length&&w.curated);
  if(emptyWord){notify('请给 '+emptyWord.base+' 添加词性和义项，或移除这个单词');editKnowledge(emptyWord,null);return}
  const missing = exam.words.find(needsSense);
  if (missing) {
    activate(missing, 'edit');
    notify('请补充 ' + missing.base + ' 的语境义');
    return;
  }
  const phrase = exam.phrases.find(p => p.text.trim() && !p.zh.trim());
  if (phrase) {
    activate(phrase, 'edit');
    notify('请确认 ' + phrase.text + ' 在原句中的含义');
    return;
  }
  const p = payload();
  p.historyId = exam.historyId;
  p.defaultTitle = todayTitle();
  p.printTitle = exam.printTitle || p.defaultTitle;
  if (!(p.words.length + p.phrases.length + p.sentences.length + p.custom.length)) return;
  try {
    sessionStorage.setItem(SHEET_KEY, JSON.stringify(p));
  } catch {
    notify('浏览器存不下这份清单，先少选一些');
    return;
  }
  // 历史存在这台设备上；存不下也不拦着出纸。
  try {
    p.historyId = saveHistory({ id: exam.historyId, title: p.printTitle, payload: p }).id;
    syncDraftHistory(p, exam.historyId || '');
    try {
      localStorage.removeItem('folio:custom:'+(exam.historyId||exam.usageId));
      if(readJSON(localStorage,'folio:custom-recovery')?.usageId===exam.usageId)localStorage.removeItem('folio:custom-recovery');
    } catch {}
    exam.historyId = p.historyId;
    historyDrawer.setCurrent(exam.historyId);
    exam.printTitle = p.printTitle;
    save();
    sessionStorage.setItem(SHEET_KEY, JSON.stringify(p));
  } catch (err) {
    if (!window.confirm('历史记录未保存。' + err.message + '。仍要继续预览吗？')) return;
  }
  confirmSelection(exam.usageId||exam.createdAt);
  return true;
}
let generating;
view.prepareSheet=()=>generating??=generateSheet().finally(()=>{generating=null});

// 登记这一步；左上角导航就按它标当前页
visit('exam');
mountPageNav({ active: 'exam' });
mountActionDock(document.querySelector('.act-dock'), view.signal);
if (!exam.mergedExam) {
  exam.marks ||= {};
  if (!Object.keys(exam.marks).length) {
    distribute(exam, 'random');
    for (const s of exam.sentences) defaultSentenceMarks(s, exam.marks);
  }
  exam.mergedExam = true;
}
if(view.previousData && view.previousData.knowledgeRevision===exam.knowledgeRevision) preserveExamEdits(view.previousData,exam);
// 旧草稿没有来源标记，只有完全符合默认集合才视作推荐，避免清除已经修改的框选。
for (const s of exam.sentences) {
  if (typeof s.recommended === 'boolean') continue;
  const keys = recommendations(s);
  const existing = Object.keys(exam.marks).filter(k => k.startsWith(s.uid + ':w') && exam.marks[k]);
  s.recommended = keys.length > 0 && keys.length === existing.length && keys.every(k => exam.marks[k]);
}
exam.words.forEach(alignKnowledge);
save();
render();
aiCheck().then(() => queueAiFill(0));

view.listen(window,'folio-title',({detail})=>{if(detail.id===exam.historyId){exam.printTitle=detail.title;save()}});
view.listen(window,'folio-settings-return',()=>aiCheck().then(()=>queueAiFill()));

mountCustom(exam.custom,()=>{
  $('empty').hidden=!!(exam.words.length+exam.phrases.length+exam.sentences.length+exam.custom.length);
  save();
  const key='folio:custom:'+(exam.historyId||exam.usageId||exam.createdAt);
  try {
    if(exam.historyId)localStorage.setItem(key,JSON.stringify(exam.custom));
    else localStorage.setItem('folio:custom-recovery',JSON.stringify(exam));
    syncDraftHistory(exam);
  } catch {notify('栏目仅保存于当前会话')}
});

mountReadingSize(undefined,view.signal);
}
