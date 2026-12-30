import {startPractice,practiceSense} from './practice.js';
import {advanceSpring} from './spring.js';
import {mountSourceEditor} from './source-editor.js';
import {senseGroups,collect,pushVersion,moveVersion} from './vocabulary.js';
import {approval,prepareExam} from './approval.js';
import {commonLines} from '../src/context-sense.js';
import {normalizePos,colorGroup as pcOf,activeGi,positionOf,rememberSense,switchOccurrence} from '../src/word-pos.js';
import {popover} from './toolbar.js';
import { preparePhrase, phraseSnapshot, resolvePhrases, phrasePending } from '/src/phrase-context.js';
import { classifySelection, recommendPhrase, selectedPhrase, restoreSelection, gapPhrase, restoreGap } from '/src/gap-phrase.js';
import { promote } from '../src/context-sense.js';
import { createReview } from './context-review.js';
import { notify, dismissNotice } from './notice.js';
import { tokenizeDocument, POS_LABEL } from '/src/tokenizer.js';
import { createDict, EXAMS } from '/src/dict.js';
import { buildFreqLevels } from '/src/freq-level.js';
import { registerFreqSource, freqSource, freqSourceList, gaokaoSource, generalSource } from './freq-sources.js';
import { segmentMarks, GRAMMAR_CATS, normalizeGrammar } from '/src/ai.js';
import { mountTokenMeter, newUsageId } from './token-meter.js';
import { callAi, isByok } from './ai-config.js';
import { mountDock, morphTrack } from './dock.js';
import { getHistory, saveVersionedEntry, saveHistory, deriveTitle } from './local-history.js';
import { mountHistoryDrawer } from './history-drawer.js';
import { mountPageNav } from './pagenav.js';
import { DEMO_TEXT, greetingText, storyText, sampleArticle } from './demo-data.js';
import { esc, readJSON, writeJSON } from './lib/store.js';
import { visit, renderSteps, saveSelectDraft, loadSelectDraft, clearSelectDraft } from './flow.js';
import {mountReadingSize} from './reading.js';
import {selectionKey} from './flow.js';
import {updateLight} from './ambient.js';

export function mount(view) {
const $ = view.get;
let practice=null;
// 选词台：左侧纸面文章 + 右侧 Words / Phrases / Sentences 三栏。
// 单击选词、拖选成短语或整句；左侧高亮与右侧清单双向对应。

const docEl = $('doc');
const scrollEl = $('scroll');
const railEl = document.getElementById('rail');
const railScrollEl = document.getElementById('rail-scroll');

// Only committed detents change layout. Pointer motion never measures text.
function mountDivider(){
  const stage=$('stage'), grip=$('reading-divider'), paper=$('paper');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const columns={key:'folio:reading-width:v1',stops:[44,56,68,78],initial:68};
  const rows={key:'folio:reading-height:v1',stops:[40,52,64,76],initial:52};
  for(const config of [columns,rows]){
    const saved=readJSON(localStorage,config.key);
    config.preferred=Number.isFinite(saved)?saved:config.initial;
  }
  let mode,stops,current,span,drag,timer,motion,compact;
  let hintTimer;
  function hint(){
    clearTimeout(hintTimer);
    if(!view.active || document.documentElement.dataset.input==='mouse')return;
    grip.setAttribute('data-hint','');
    hintTimer=setTimeout(()=>grip.removeAttribute('data-hint'),900);
  }
  const nearest=value=>stops.reduce((a,b)=>Math.abs(value-b)<Math.abs(value-a)?b:a);
  const coordinate=e=>mode===rows?e.clientY:e.clientX;
  function finish(){
    if(!motion)return;
    const {layer,animations}=motion;
    motion=null;
    animations.forEach(a=>a.cancel());
    layer.remove();
    view.refreshMask?.();
  }
  // Stretch only a temporary paper backing. A transform on the text itself
  // would invalidate the Range rectangles used for word highlights.
  function spring(before){
    const vertical=mode===rows;
    const after=paper.getBoundingClientRect();
    const delta=vertical?before.height-after.height:before.width-after.width;
    if(Math.abs(delta)<.5)return;
    const layer=document.createElement('div');
    layer.className='divider-paper';
    layer.setAttribute('aria-hidden','true');
    const style=getComputedStyle(paper);
    Object.assign(layer.style,{width:after.width+'px',height:after.height+'px',
      background:style.backgroundColor,borderRadius:style.borderRadius,boxShadow:style.boxShadow});
    stage.insertBefore(layer,paper);
    const easing=getComputedStyle(stage).getPropertyValue('--spring-panel').trim();
    const options={duration:420,easing};
    const shift=vertical?'0 '+delta+'px':delta+'px 0';
    const start=vertical?'1 '+before.height/after.height:before.width/after.width+' 1';
    const flat={backgroundColor:'transparent',boxShadow:'none'};
    const animations=[
      layer.animate([{scale:start},{scale:'1 1'}],options),
      paper.animate([flat,flat],{...options,fill:'both'}),
      grip.animate([{translate:shift},{translate:'0 0'}],options),
    ];
    for(const el of [scrollEl,railScrollEl,railEl.querySelector('.rail-bar')]){
      if(!el || el.hidden)continue;
      const first=el===scrollEl?{opacity:.42}:{opacity:.36,translate:shift};
      animations.push(el.animate([first,{opacity:1,translate:'0 0'}],options));
    }
    motion={layer,animations};
    animations[0].onfinish=()=>{if(motion?.layer===layer)finish()};
  }
  function apply(next,animate=true){
    if(next===current)return;
    const before=animate && !reduced.matches && !view.entry && (motion?.layer||paper).getBoundingClientRect();
    finish();
    current=next;
    stage.style.setProperty(mode===rows?'--reading-height':'--reading-share',mode===rows?next+'%':next/100);
    grip.setAttribute('aria-valuenow',next);
    grip.setAttribute('aria-valuetext','原文 '+next+'%');
    if(before)spring(before);
    view.reflow?.();
  }
  function save(next){
    mode.preferred=next;
    writeJSON(localStorage,mode.key,next);
    apply(nearest(next));
  }
  function stop(){
    clearTimeout(timer);
    const id=drag?.id;
    drag=null;
    if(id!=null && grip.hasPointerCapture(id))grip.releasePointerCapture(id);
    stage.classList.remove('is-resizing');
    delete grip.dataset.ratio;
    if(id!=null)hint();
  }
  function resize(){
    if(!view.active || !stage.clientWidth)return;
    const stacked=getComputedStyle(stage).display==='flex';
    const nextMode=stacked?rows:columns;
    // The hit target extends over both panes. Only the grid gap consumes space.
    const style=getComputedStyle(stage);
    const available=stacked?stage.clientHeight:stage.clientWidth-parseFloat(style.getPropertyValue('--rail-gap'))-12;
    if(mode===nextMode && span===available)return;
    stop();
    finish();
    if(mode!==nextMode)hint();
    mode=nextMode;
    stage.toggleAttribute('data-stacked',stacked);
    span=available;
    compact=!stacked && span<740;
    const minimum=stacked?Math.min(160,span*.36):Math.min(compact?195:250,span*.43);
    const remaining=stacked?Math.min(216,span*.46):Math.min(220,span*.43);
    const candidates=compact?[36,44,50,56,64]:mode.stops;
    stops=candidates.filter(n=>span*n/100>=minimum && span*(100-n)/100>=remaining);
    if(stops.length<2)stops=[44,50,56];
    grip.setAttribute('aria-orientation',stacked?'horizontal':'vertical');
    grip.setAttribute('aria-label',stacked?'调整原文高度':'调整原文宽度');
    grip.title=stacked?'上下拖动分档，双击恢复默认':'左右拖动分档，双击恢复默认';
    grip.setAttribute('aria-valuemin',stops[0]);
    grip.setAttribute('aria-valuemax',stops.at(-1));
    current=null;
    // A desktop preference outside the available range should not pin
    // the mobile divider to a limit on first use.
    const outside=mode.preferred<stops[0] || mode.preferred>stops.at(-1);
    apply(nearest(compact && outside?50:mode.preferred),false);
  }
  function follow(e){
    const value=drag.start+100*(coordinate(e)-drag.origin)/span;
    const next=nearest(value);
    // A small dead band prevents jitter around a midpoint.
    if(next===drag.next || Math.abs(value-drag.next)-Math.abs(value-next)<1.6)return;
    drag.next=next;
    grip.dataset.ratio=next+'%';
    clearTimeout(timer);
    timer=setTimeout(()=>{if(drag && view.active)apply(next)},85);
  }
  grip.addEventListener('pointerdown',e=>{
    if(e.button || !e.isPrimary || drag || !mode)return;
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    stage.classList.add('is-resizing');
    grip.dataset.ratio=current+'%';
    drag={id:e.pointerId,origin:coordinate(e),start:current,next:current};
  });
  grip.addEventListener('pointermove',e=>{if(drag?.id===e.pointerId)follow(e)});
  grip.addEventListener('pointerup',e=>{
    if(drag?.id!==e.pointerId)return;
    follow(e);
    const {start,next}=drag;
    stop();
    if(start!==next)save(next);
    else apply(start);
  });
  function cancel(){
    if(!drag)return;
    const {start}=drag;
    stop();
    apply(start,false);
  }
  grip.addEventListener('pointercancel',cancel);
  grip.addEventListener('lostpointercapture',cancel);
  view.listen(window,'blur',cancel);
  grip.addEventListener('dblclick',()=>save(compact?50:mode.initial));
  grip.addEventListener('keydown',e=>{
    if(!mode || drag)return;
    const i=stops.indexOf(current);
    const prev=stops[Math.max(0,i-1)],next=stops[Math.min(stops.length-1,i+1)];
    const keys=mode===rows?{ArrowUp:prev,ArrowDown:next}:{ArrowLeft:prev,ArrowRight:next};
    const value={...keys,Home:stops[0],End:stops.at(-1),Enter:compact?50:mode.initial}[e.key];
    if(!Number.isFinite(value))return;
    e.preventDefault();
    save(value);
  });
  const observer=new ResizeObserver(resize);
  observer.observe(stage);
  view.signal.addEventListener('abort',()=>{observer.disconnect();stop();finish();clearTimeout(hintTimer)},{once:true});
  view.listen(window,'folio-view',resize);
  view.listen(reduced,'change',finish);
  resize();
  return ()=>{cancel();finish();clearTimeout(hintTimer);grip.removeAttribute('data-hint')};
}
const stopDivider=mountDivider();

let dict = null;
let review, reviewOnline = false;
// 相近词表（WordNet 派生 + 同义 + 反义），key 是小写原形
let REL = {};
// 自建高考真题词频（2010–2024 阅读+完形），key 是小写原形；独立于 zipf 档位
let FREQ = {};
// 真题词频四等分：base -> 0..3；Level 4 专指 FREQ 里没有的词
let FREQ_LEVEL = new Map();
// focus: 最近一次选中/点到的条目。右栏永远把三类全部摊开，只有它展开细节（考场标签、相近词、语法）
const state = { doc: null, words: new Map(), phrases: new Map(), sentences: new Map(), bands: new Set(), freq: 'gaokao', focus: null, recent: [], auto: new Set() };
// 词频来源记在 localStorage：换一篇文章、下次打开还是同一个来源
const SRC_KEY = 'select-freq-src-v1';
const EXAM_LABEL = Object.fromEntries(EXAMS.map((e) => [e.code, e.label]));
const EXAM_SHORT = Object.fromEntries(EXAMS.map((e) => [e.code, e.short]));

// recent 是选中顺序栈：最后一项就是右栏「当前」显示的东西
function forget(kind, key) {
  const i = state.recent.findIndex((r) => r.kind === kind && r.key === key);
  if (i >= 0) state.recent.splice(i, 1);
}
function remember(kind, key) {
  forget(kind, key);
  state.recent.push({ kind, key });
}

// ---- 右栏：全量渲染 + 缩略显示 ----
// 详情展开可恢复，词性底色只跟随本次点击。
let lightKey = '';
function refreshLight() {
  if (!view.active)return;
  if (!state.words.has(lightKey)) lightKey = '';
  updateLight(state.words, lightKey, state.auto.size > 0);
}
function mixLight() {
  if (!lightKey) return;
  lightKey = '';
  refreshLight();
}
view.listen(document,'click', mixLight, true);
view.listen(document,'wheel', mixLight, { capture: true, passive: true });
view.listen(document,'touchmove', mixLight, { capture: true, passive: true });
view.listen(document,'keydown', mixLight, true);
view.listen(window,'pagehide', mixLight);
function setFocus(kind, key) {
  if (kind && following) setFollowing(false);
  state.focus = kind ? { kind, key: String(key || '') } : null;
  if(kind!=='w')refreshLight();
}
function isFocused(kind, key) {
  return Boolean(state.focus && state.focus.kind === kind && state.focus.key === String(key || ''));
}

// 原顺序：词/短语/句都按在原文里第一次出现的位置排
function firstGi(e) {
  const g = e && e.gis && e.gis.length ? Number(e.gis[0]) : NaN;
  return Number.isFinite(g) ? g : Number.MAX_SAFE_INTEGER;
}

// A single visible title shares the control row outside the scrolling mask.
// Keep the in-flow headings for section spacing and screen readers.
const railBar=railEl.querySelector('.rail-bar');
const pinnedTitle=document.createElement('span');
pinnedTitle.className='rail-title';
pinnedTitle.setAttribute('aria-hidden','true');
railBar.prepend(pinnedTitle);
const sections=[...railScrollEl.querySelectorAll('.rail-sec')];
function railHead(){return railBar.offsetHeight}
function syncRailTitle(){
  if(!view.active)return;
  const top=railScrollEl.getBoundingClientRect().top;
  const height=railHead();
  const titles=sections.filter(s=>s.classList.contains('on')).map(s=>s.firstElementChild);
  const offsets=titles.map(title=>title.getBoundingClientRect().top-top);
  let active=0;
  offsets.forEach((y,i)=>{if(y<=height)active=i});
  titles.forEach((title,i)=>{
    // Fade the incoming label before its glyphs reach the masked strip.
    const alpha=i<=active?0:Math.min(1,Math.max(0,(offsets[i]-height)/16));
    if(title.style.opacity!==String(alpha))title.style.opacity=alpha;
  });
  const label=titles[active]?.textContent||'';
  if(pinnedTitle.textContent===label)return;
  pinnedTitle.textContent=label;
  if(label && !matchMedia('(prefers-reduced-motion: reduce)').matches){
    pinnedTitle.getAnimations().forEach(animation=>animation.cancel());
    pinnedTitle.animate([{opacity:.55},{opacity:1}],{duration:145,easing:'ease-out'});
  }
}
view.listen(railScrollEl,'scroll',syncRailTitle,{passive:true});
view.listen(window,'folio-view',syncRailTitle);
const titleObserver=new ResizeObserver(syncRailTitle);
for(const section of [...sections,railBar])titleObserver.observe(section);
view.signal.addEventListener('abort',()=>titleObserver.disconnect(),{once:true});
// 把右栏滚到某一条，留出标题带的高度，别让卡片贴着上沿
function railTo(kind, key, behavior = 'smooth') {
  if (!railEl || !railScrollEl) return;
  const li = railScrollEl.querySelector('li[data-kind="' + kind + '"][data-key="' + CSS.escape(String(key)) + '"]');
  if (!li) return;
  const top = li.getBoundingClientRect().top - railScrollEl.getBoundingClientRect().top +
    railScrollEl.scrollTop-railHead();
  if (kind === 'w') railScrollEl.style.setProperty('--word-top', Math.max(0, Math.ceil(top)) + 'px');
  railScrollEl.scrollTo({ top: Math.max(0, top), behavior });
}

let railMini = false;
function setRailMini(on) {
  stopRows();
  railMini = Boolean(on);
  if (railEl) railEl.classList.toggle('mini', railMini);
  const btn = $('rail-mini');
  if (btn) {
    btn.setAttribute('aria-pressed', String(railMini));
    btn.title = railMini ? '正常显示' : '缩略显示';
    btn.setAttribute('aria-label', btn.title);
  }
  // 清除旧排版占位，调用方可用原首行重新定位。
  if (railScrollEl) {
    railScrollEl.style.removeProperty('--word-top');
    railScrollEl.scrollTop = 0;
  }
}

// 词性一律英文简写（纸面上就是 n./vt./adj.），与词库的 POS_ABBR 对齐
const POS_ABBR_UI = {
  n: 'n.', v: 'v.', adj: 'adj.', adv: 'adv.', pron: 'pron.', det: 'det.', prep: 'prep.',
  conj: 'conj.', num: 'num.', aux: 'aux.', modal: 'modal.', rel: 'rel.', np: 'n.', '?': '',
};
const posZh = (p) => (dict && dict.posAbbr(p)) || POS_ABBR_UI[p] || '';

// ---- AI 补位：词库没释义的词、需要语法标注的句子 ----
// 只把「缺什么」发给 AI：有自带 Key 就浏览器直连服务商，否则走 /api/ai 云端。
const AI = {
  configured: null,   // null 未探测 / true / false
  gloss: new Map(),   // base -> { zh, pos }
  grammar: new Map(), // 句子 key -> 标注结果
  tr: new Map(),      // 句子 key -> 中文译文
  pendingG: new Set(),
  pendingS: new Set(),
  pendingT: new Set(),
  missG: new Set(),   // 问过但没拿到，别再反复打
  missS: new Set(),
  missT: new Set(),
  forced: new Set(),  // 点过 👎 的词：释义改用 AI 重答的那条（哪怕词库里有）
};

// ---- 重做 / 移除 ----
// 重做＝把这一条打回重问：换更强的推理、不吃旧缓存（见 ai-config 的 retry）。
// 两个按钮平时藏着，鼠标靠近这一条才露出来；触屏设备常驻半透明。
const REDO_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true">' +
  '<path d="M3.5 10a8.75 8.75 0 0 1 14.69-4.19L21 8.62M21 3.4v5.22h-5.22' +
  'M20.5 14a8.75 8.75 0 0 1-14.69 4.19L3 15.38M3 20.6v-5.22h5.22"/></svg>';
const entryFor=(kind,key)=>({w:state.words,p:state.phrases,s:state.sentences})[kind].get(key);
const useKey=(kind,w)=>kind==='w'?String(activeGi(w)??'related'):'entry';
function snapshotEntry(kind,w){
  if(kind==='w'){
    const value=senseOf(w);
    return {knowledge:w.knowledge,curated:w.curated,items:value.items,pos:value.pos,abbr:value.abbr,source:value.source||'dictionary'};
  }
  if(kind==='p')return {zh:w.zh,source:w.contextSource};
  return {zh:AI.tr.get(w.key)||'',grammar:AI.grammar.get(w.key),source:w.source};
}
function installVersion(kind,w,data){
  if(kind==='w'){
    AI.forced.delete(w.base);
    if(data.knowledge){
      w.knowledge=data.knowledge;w.curated=data.curated??true;
      w.occurrenceSenses={};
      for(const r of w.knowledge)for(const gi of r.occurrenceIds)w.occurrenceSenses[gi]={pos:r.pos,abbr:r.pos+'.',items:[r.definition],source:r.source};
    }
    w.contextSense={items:data.items,pos:data.pos,abbr:data.abbr,source:data.source||'manual'};w.pos=data.pos;delete w.restoredOn;
    rememberSense(w,data);
  }else if(kind==='p'){
    Object.assign(w,{zh:data.zh,contextSource:data.source,ai:data.source==='ai',checked:true});
  }else{
    if (data.zh) { AI.tr.set(w.key,data.zh); AI.missT.delete(w.key); }
    else AI.tr.delete(w.key);
    if (data.grammar) { AI.grammar.set(w.key,data.grammar); AI.missS.delete(w.key); }
    else AI.grammar.delete(w.key);
    w.source=data.source;
  }
}
function persistVersion(kind,w){
  if(!draftHistId)return;
  const data=snapshotEntry(kind,w);
  const entry={...w,...data,contextSource:data.source,sentenceKey:w.key};
  if(kind==='w'){
    entry.knowledge=knowledgeFor(w,senseOf(w));
    entry.gi=activeGi(w);
  }
  try{saveVersionedEntry(draftHistId,state.doc.text,kind,entry)}
  catch{tip('项目版本未能写入本地历史，请检查存储空间')}
}
function recordVersion(kind,w,previous,next,source){
  const id=useKey(kind,w);
  const histories=w.versions??={};
  histories[id]=pushVersion(histories[id],previous,next,source);
  installVersion(kind,w,next);
  if(kind==='w'){
    const row=histories[id].versions.at(-1);
    row.data.knowledge=structuredClone(knowledgeFor(w,senseOf(w)));
    row.data.curated=!!w.curated;
  }
  persistVersion(kind,w);
}
function stepVersion(kind,key,step){
  const w=entryFor(kind,key);
  if(!w||w.redoing)return;
  const data=moveVersion(w.versions?.[useKey(kind,w)],step);
  if(!data)return;
  installVersion(kind,w,data);
  persistVersion(kind,w);
  renderRail();saveDraftNow();
}
function acts(kind, key) {
  const k = esc(key);
  const w=entryFor(kind,key), history=w?.versions?.[useKey(kind,w)];
  const step=(d,label)=>'<button type="button" class="version" data-kind="'+kind+'" data-key="'+k+'" data-step="'+d+'" title="'+label+'" aria-label="'+label+'"'+(!w?.redoing&&history?.versions[history.cursor+d]?'':' disabled')+'><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3"/></svg></button>';
  return '<span class="acts">'+step(-1,'回退释义')+step(1,'恢复释义')+
    '<button class="redo" type="button" '+(w?.redoing?'disabled':'')+' data-kind="' + kind + '" data-key="' + k + '" title="重新生成" aria-label="重新生成">' + REDO_ICON + '</button>' +
    '<button class="x" type="button" data-kind="' + kind + '" data-key="' + k + '" title="移除" aria-label="移除">×</button>' +
    '</span>';
}

// 词频信号：四根由低到高的竖线，Level 0–4 依次点亮，没轮到的越往后越淡；
// Level 4（当前来源词表里没有）在末尾多一个小点，和纸面清单上的 * 对得上。
function sig(band) {
  if (!band) return '';
  const lv = Math.max(0, BAND_ORDER.indexOf(band));
  const bars = [[0.6, 6, 1.7, 6], [4.6, 4.2, 1.7, 7.8], [8.6, 2.4, 1.7, 9.6], [12.6, 0.6, 1.7, 11.4]];
  let rects = '';
  bars.forEach((b, i) => {
    const op = i <= lv ? 1 : Math.max(0.14, 0.42 - (i - lv - 1) * 0.14);
    rects += '<rect x="' + b[0] + '" y="' + b[1] + '" width="' + b[2] + '" height="' + b[3] + '" rx="0.85" opacity="' + op.toFixed(2) + '"/>';
  });
  if (band === 'out') rects += '<circle cx="16.8" cy="10.7" r="1.15"/>';
  const src = activeSource();
  const desc = src && src.bandDesc ? src.bandDesc[band] : '';
  const title = BAND_NAME[band] + (src ? ' · ' + src.label + '词频' : '') + (desc ? '：' + desc : '');
  return '<svg class="sig" viewBox="0 0 18 12" role="img" aria-label="' + esc(title) + '" data-band="' + band + '">' +
    '<title>' + esc(title) + '</title><g fill="currentColor">' + rects + '</g></svg>';
}

let usageId, usage = { calls:0 };
const useArticle = mountTokenMeter(data=>{ usage=data; renderAi(); }, { aiStatus: true });

function renderAi() {
  const dot = $('ai-dot');
  if (dot) dot.dataset.on = AI.configured ? '1' : '0';
  const tok = $('ai-tok');
  const cost = $('ai-cost');
  if (!tok || !cost) return;
  if (AI.configured === null) { tok.textContent = '检查 AI 中…'; cost.textContent = ''; return; }
  if (!AI.configured) { tok.textContent = '未配置 AI'; cost.textContent = ''; return; }
  tok.textContent=reviewOnline?'AI 已连接':'AI 未登录';
  cost.textContent='';
}

// ---- 右下控件坞：档位/选词/修改/生成/用量五个方块，条 ↔ 环由同一个进度驱动 ----
const basket=$('basket'), basketPanel=document.querySelector('.basket-body');
basketPanel.id='basket-pop';
basket.setAttribute('aria-controls',basketPanel.id);
const dock = mountDock($('dock'),{
  onOpen:()=>popover(basket,basketPanel,true,()=>dock.closeAll()),
  onClose:()=>popover(basket,basketPanel,false),
});
const levelRail = morphTrack($('level-rail'), { dots: 5, radius: 17, inset: 44, stroke: 6, selStroke: 3, tick: 4.5 });
$('level-rail').setAttribute('viewBox', '0 0 56 56');

const rangeRail=morphTrack($('freq-svg'),{dots:5,radius:17,inset:14,stroke:6,selStroke:3,tick:4.5});
const frequency=$('frequency');
function drawRange(lo,hi){
  rangeRail.setRange(lo,hi);
  $('level-label').textContent=lo<0?'未选择':lo===hi?'Level '+lo:'Level '+lo+' – '+hi;
}
function resizeRange(){if(frequency.open)rangeRail.draw($('level-hit').clientWidth,52,1)}
const levelButton=$('level-face');
levelButton.setAttribute('aria-controls','frequency');
function setFrequency(open){
  if(open)frequency.show();else frequency.close();
  levelButton.setAttribute('aria-expanded',String(open));
  popover(levelButton,frequency,open,()=>setFrequency(false));
  if(open){resizeRange();syncSeg()}
}
levelButton.onclick=()=>setFrequency(!frequency.open);
$('freq-close').onclick=()=>{setFrequency(false);levelButton.focus()};
view.listen(window,'resize',resizeRange);
$('level-hit').onkeydown=e=>{
  if(!['ArrowRight','ArrowLeft'].includes(e.key))return;
  e.preventDefault();
  const [a,b]=bandRange()||[0,0];
  const next=Math.max(0,Math.min(4,b+(e.key==='ArrowRight'?1:-1)));
  applyAuto(new Set(e.shiftKey?BAND_ORDER.slice(Math.min(a,next),Math.max(a,next)+1):[BAND_ORDER[next]]));
};

// 同一条被问过几次：第一次没拿全会自动重做一轮，还没拿到就认了，不再反复烧 token
const RETRY_MAX = 2;
const tries = new Map();
function bumpTry(key) { const n = (tries.get(key) || 0) + 1; tries.set(key, n); return n; }


const AI_STORE = 'select-ai-v1';
const ctxCache = new Map();
// 文本纠错的临时状态：保留原文，纠错后可撤销
const fix = { busy: false, original: '', result: '', changes: [], skip: false };

function aiLoad() {
  try {
    const raw = localStorage.getItem(AI_STORE);
    if (!raw) return;
    const o = JSON.parse(raw);
    if (o && o.gloss) for (const [k, v] of Object.entries(o.gloss)) AI.gloss.set(k, v);
    // 句子下标仅在本篇有效，句法和译文从对应草稿恢复。
  } catch {
    /* 本地缓存坏了就当没有 */
  }
}

function aiSave() {
  try {
    const cap = (m, n) => Object.fromEntries([...m.entries()].slice(-n));
    localStorage.setItem(AI_STORE, JSON.stringify({
      gloss: cap(AI.gloss, 400), grammar: cap(AI.grammar, 120), tr: cap(AI.tr, 120),
    }));
  } catch {
    /* 无痕模式写不进去，忽略 */
  }
}

async function aiStatus() {
  if (isByok()) {
    reviewOnline = true;
    review?.schedule();
    AI.configured = true;
    renderAi();
    queueAi();
    return;
  }
  try {
    const r = await fetch('/api/ai/status');
    const j = await r.json();
    AI.configured = Boolean(j && j.configured);
    reviewOnline = AI.configured && j.login !== false;
  } catch {
    reviewOnline = false;
    AI.configured = false;
  }

  // 首屏渲染常常早于这次探测：探测回来再补一遍，别让缺释义的项一直挂着
  if (AI.configured) queueAi();
  if (reviewOnline) review?.schedule();
  renderAi();
}


// 这个词第一次出现所在的整句，给 AI 当语境（释义要按语境取，不能只按拼写）
function contextOf(base) {
  const gi = state.words.get(base)?.gi;
  if (gi != null) return sentenceAt(gi)?.text || '';
  if (ctxCache.has(base)) return ctxCache.get(base);
  let out = '';
  for (const t of state.doc.tokens) {
    if (t.kind !== 'word' || t.base !== base) continue;
    const s = sentenceAt(t.gi);
    out = s ? s.text : '';
    break;
  }
  ctxCache.set(base, out);
  return out;
}

// 同一短语在文中不同位置的释义、操作和高亮各自独立。
function phraseKey(p) {
  return p.text.toLowerCase() + '@' + p.gis.join(',');
}

async function reviewPhrases(redo) {
  const rows = redo ? [redo] : [...state.phrases.values()].filter(p =>
    p.ctx && (reviewOnline || !p.zh) && p.contextSource !== 'manual' && p.contextSource !== 'ai' && !p.checked && !phrasePending(p));
  if (!rows.length) return;
  const doc = state.doc;
  const job = resolvePhrases(rows, reviewOnline ? callAi : null, Boolean(redo));
  if (reviewOnline) renderRail();
  await job;
  if (doc !== state.doc) return;
  if (redo && redo.contextSource !== 'ai') tip('未能重新生成语境义，可在考查页手动确认');
  if (reviewOnline || rows.some(p => p.zh)) {
    renderRail();
    queueDraftSave();
  }
}

let leaving=false,railFrame=0,aiTimer;
const sentenceJobs=new Set();
function laterRail(){
  if(!railFrame)railFrame=requestAnimationFrame(()=>{railFrame=0;renderRail()});
}
function sentenceJob(job){
  sentenceJobs.add(job);
  job.finally(()=>sentenceJobs.delete(job));
}
function queueAi() {
  if (practice || !state.doc || leaving) return;
  reviewPhrases();
  if (!reviewOnline) return;
  queueGlosses();
  for (const s of state.sentences.values()) {
    if(s.redoing)continue;
    if(!AI.grammar.has(s.key)&&!AI.pendingS.has(s.key)&&!AI.missS.has(s.key))sentenceJob(queueGrammar(s));
    if(!AI.tr.has(s.key)&&!AI.pendingT.has(s.key)&&!AI.missT.has(s.key))sentenceJob(queueTranslate(s));
  }
}



function queueGlosses() {
  const miss = [];
  for (const w of state.words.values()) {
    // 正文词（含无词条的词）由语境复核统一处理，避免重复发送补词请求。
    if (w.gis.length || w.contextSense) continue;
    if (dictGloss(w) || AI.gloss.has(w.base) || AI.pendingG.has(w.base) || AI.missG.has(w.base)) continue;
    miss.push({ w: w.base, ctx: contextOf(w.base) });
  }
  if (!miss.length) return;
  const doc=state.doc;
  for (const it of miss) AI.pendingG.add(it.w);
  // 字典外的联想词分批并行补义。等待期间被移除的词无需再发送。
  let next=0;
  async function worker() {
    while (doc===state.doc && next<miss.length) {
      const batch=miss.slice(next,next+24).filter(it=>{
        if (state.words.has(it.w)) return true;
        AI.pendingG.delete(it.w);
        return false;
      });
      next+=24;
      if (batch.length) await flushGloss(batch);
    }
  }
  setTimeout(()=>{
    const slots=Math.min(6,Math.ceil(miss.length/24));
    for(let i=0;i<slots;i++)worker();
  },100);
}

// 一次没拿全的条目：自动带 retry 再问一轮（服务端换更强的模型），两轮还没拿到就认了，
// 免得「缺的永远是缺的」，也免得用户自己去挨个点。why='miss' 是「有漏项」，'bad' 是「用户判错」。
function retryGlosses(missing, why) {
  if (!missing.length) return;
  const again = [];
  for (const it of missing) {
    if (bumpTry(it.w) >= RETRY_MAX) continue;
    AI.missG.delete(it.w);
    AI.pendingG.add(it.w);
    again.push(it);
  }
  if (!again.length) return;
  renderRail();
  const doc=state.doc;
  setTimeout(() => {if(doc===state.doc)flushGloss(again, why)}, 500);
}

async function flushGloss(batch, why) {
  const got = new Set(),doc=state.doc;
  try {
    const j = await callAi({ task: 'gloss', items: batch, retry: why || undefined });
    if(doc!==state.doc)return;
    for (const it of j.items || []) {
      if (it && it.w && it.zh) { AI.gloss.set(it.w, { zh: it.zh, pos: it.pos || '' }); got.add(it.w); }
    }
    for (const it of batch) if (!got.has(it.w)) AI.missG.add(it.w);
    aiSave();
  } catch (err) {
    if(doc!==state.doc)return;
    console.warn('AI 补释义失败：', err);
    for (const it of batch) if (!got.has(it.w)) AI.missG.add(it.w);
    tip('AI 补释义失败，' + String(err.message || err));
  } finally {
    if(doc!==state.doc)return;
    for (const it of batch) AI.pendingG.delete(it.w);
    // 先释放首轮占位，再登记补查，避免渲染时重复请求。
    if (!why) retryGlosses(batch.filter(it=>!got.has(it.w) && state.words.has(it.w)), 'miss');
    laterRail();
  }
}

// 单词补释义：重做（👎）和自动补漏都走这里
async function askGlossOne(key, ctx, why) {
  const owner=state.words.get(key), gi=owner && activeGi(owner);
  AI.pendingG.add(key);
  renderRail();
  const got = new Set();
  try {
    const j = await callAi({ task: 'gloss', items: [{ w: key, ctx: ctx || '' }], retry: why || undefined });
    if(!owner || owner!==state.words.get(key) || activeGi(owner)!==gi || !AI.forced.has(key))return false;
    for (const it of j.items || []) {
      if (it?.w===key && it.zh) { AI.gloss.set(key, { zh: it.zh, pos: normalizePos(it.pos) }); got.add(key); }
    }
    if (!got.size) AI.missG.add(key);
    aiSave();
    return got.size > 0;
  } catch (err) {
    console.warn('AI 重做释义失败：', err);
    AI.missG.add(key);
    tip('重做失败，' + String(err.message || err));
    return false;
  } finally {
    AI.pendingG.delete(key);
    renderRail();
  }
}

async function queueGrammar(s, why) {
  if (!s) return;
  if (AI.grammar.has(s.key) || AI.pendingS.has(s.key)) return;
  if (state.sentences.get(s.key)!==s || !why && AI.missS.has(s.key)) return;
  AI.pendingS.add(s.key);
  laterRail();
  try {
    const j = await callAi({ task: 'grammar', sentence: s.text, retry: why || undefined });
    if (state.sentences.get(s.key)!==s)return;
    if (j.data) { AI.grammar.set(s.key, j.data); AI.missS.delete(s.key); }
    else if (!why && bumpTry('s:' + s.key) < RETRY_MAX) {
      // 没标注出来：隔一会儿带 retry 再问一次，别让这张卡停在「未能标注」
      AI.missS.add(s.key);
      setTimeout(() => {if(state.sentences.get(s.key)===s)sentenceJob(queueGrammar(s,'miss'))},600);
    } else AI.missS.add(s.key);
    aiSave();
  } catch (err) {
    if(state.sentences.get(s.key)!==s)return;
    console.warn('AI 语法标注失败：', err);
    AI.missS.add(s.key);
    tip('AI 句法标注失败，' + String(err.message || err));
  } finally {
    if(state.sentences.get(s.key)!==s)return;
    AI.pendingS.delete(s.key);
    laterRail();
  }
}

async function queueTranslate(s) {
  if (!s || !reviewOnline) return;
  if (AI.tr.has(s.key) || AI.pendingT.has(s.key) || AI.missT.has(s.key)) return;
  AI.pendingT.add(s.key);
  try {
    const j = await callAi({ task: 'translate', sentences: [s.text] });
    if(state.sentences.get(s.key)!==s)return;
    const it = (j.items || [])[0];
    if (it && it.zh) AI.tr.set(s.key, it.zh);
    else AI.missT.add(s.key);
    aiSave();
  } catch (err) {
    if(state.sentences.get(s.key)!==s)return;
    console.warn('AI 译文失败：', err);
    AI.missT.add(s.key);
  } finally {
    if(state.sentences.get(s.key)!==s)return;
    AI.pendingT.delete(s.key);
    laterRail();
  }
}

async function loadDict() {
  try {
    const get = async (f) => {
      const r = await fetch('/src/data/' + f);
      if (!r.ok) throw new Error(f + ' ' + r.status);
      return r.json();
    };
    const [gk, lemma, words, rel, zipf, freq] = await Promise.all([
      get('gk.json'), get('lemma.json'), get('words.json'), get('rel.json').catch(() => ({})),
      get('zipf.json').catch(() => ({})), get('exam-freq.json').catch(() => ({})),
    ]);
    dict = createDict({ gk, lemma, words, zipf });
    REL = rel || {};
    FREQ = (freq && freq.words) || {};
    FREQ_LEVEL = buildFreqLevels(FREQ);
    // 数据齐了才注册来源：来源里的 band()/freqOf() 直接闭包这两份数据
    registerFreqSource(gaokaoSource({ dict, freq: FREQ, levels: FREQ_LEVEL }));
    registerFreqSource(generalSource({ dict }));
      } catch (err) {
    console.warn('词库未加载：', err);
  }
}

// ---- 渲染正文：每个 token 一个 span，token 之间的空白照原文补回 ----
function applySourceStyles() {
  let end=0;
  for(const p of state.doc.paragraphs) {
    const el=docEl.children[p.index];
    const extra=state.doc.text.slice(end,p.start).split('\n').length-3;
    if(extra>0)el.style.setProperty('--extra-gap',extra+'em');
    el.dataset.level=state.sourceStyles[p.index] || 0;
    end=p.end;
  }
  geometry=null;
}
function renderDoc() {
  const d = state.doc;
  const out = [];
  for (const p of d.paragraphs) {
    out.push('<p>');
    let cursor = p.start;
    for (const s of p.sentences) {
      for (const t of s.tokens) {
        if (t.start > cursor) {
          // 词与词之间的空白单独成 span：短语高亮要连成一整条，才不留缝
          const gap = d.text.slice(cursor, t.start);
          out.push(/^\s+$/.test(gap)
            ? '<span class="ws" data-after="' + (t.gi - 1) + '">' + esc(gap) + '</span>'
            : esc(gap));
        }
        const isWord = t.kind === 'word';
        out.push('<span class="' + (isWord ? 'tk' : 'tk plain') + '" data-gi="' + t.gi + '"' +
          (isWord ? ' data-base="' + esc(t.base) + '" data-pc="' + pcOf(t.pos) + '" data-band="' + (bandOfToken(t) || 'base') + '"' : '') +
          '>' + esc(t.text) + '</span>');
        cursor = t.end;
      }
    }
    if (p.end > cursor) out.push(esc(d.text.slice(cursor, p.end)));
    out.push('</p>');
  }
  geometry=null;
  readingLines=[];
  docEl.innerHTML = out.join('');
  applySourceStyles();
  tokenSpans = new Map([...docEl.querySelectorAll('[data-gi]')].map(el => [Number(el.dataset.gi), el]));
}

let tokenSpans = new Map();
const occurrences=new Map();
const spanOf = gi => tokenSpans.get(Number(gi));

// 同一个词的全部出现位置（清单按原形归并，高亮同步所有出现处）
function occurrencesOfBase(base) {
  return occurrences.get(base)||[];
}

function sentenceAt(gi) {
  const d = state.doc;
  const t = d.tokens[gi];
  if (!t) return null;
  const p = d.paragraphs[t.paragraph];
  const s = p && p.sentences[t.sentence];
  if (!s) return null;
  return { key: t.paragraph + ':' + t.sentence, text: s.text.trim(), gis: s.tokens.map((x) => x.gi) };
}



// 三层高亮：句子框（最底）→ 短语色条（占下半）→ 单词色块（整块，或与短语重叠时只占上半）
// 同一个词可能同时是「选中的单词」「短语的一部分」「整句覆盖」，三层各画各的，靠 DOM 顺序叠起来。
const HL_PAD = 4;   // 句子框等比放大的距离；切片两端也让出这么多，留出呼吸感
const HL_MID = 0.5; // 上、下半的分界
const HL_R = 7;     // 圆角

// 短语色条：只压字高的下半截（上边齐、底角圆）。
// 折行处断开；中间夹成分的短语只画头尾两截，朝着空隙的一端用直角收口——圆角表示这里结束，直角表示还没完。
function paintBands() {
  const layer = document.getElementById('bands');
  if (!layer) return;
  // Keep existing phrase nodes and their animation timelines through reflows.
  const old=new Map([...layer.children].map(el=>[el.dataset.part,el]));
  let key,index;
  // 只占字高的下半截；同一短语内相邻词按中线拼接，拼缝处直角，所以整条是一条连续的色带
  const words=new Set();
  for(const word of state.words.values())for(const gi of word.gis||[])words.add(gi);
  const put = (gis, keepStart, keepEnd) => {
    const independent=keepStart && keepEnd && !gis.some(gi=>words.has(gi));
    for (const run of markRuns(gis)) {
      for (const s of markSlices(run)) {
        const id=key+':'+index++;
        let d=old.get(id);
        if(d)old.delete(id);
        else{
          d=document.createElement('div');
          d.className='band';
          d.dataset.part=id;
          layer.appendChild(d);
        }
        d.style.left = (s.left).toFixed(2) + 'px';
        d.style.width = (s.right - s.left).toFixed(2) + 'px';
        d.style.top = (s.top + s.height * HL_MID).toFixed(2) + 'px';
        d.style.height = (s.height * (1 - HL_MID)).toFixed(2) + 'px';
        const bl = s.first && keepStart ? HL_R : 0;
        const br = s.last && keepEnd ? HL_R : 0;
        d.style.borderRadius = independent
          ? [bl,br,br,bl].map(r=>r?'999px':'0').join(' ')
          : '0 0 ' + br + 'px ' + bl + 'px';
      }
    }
  };
  for (const [phraseId,p] of state.phrases) {
    key=phraseId;
    index=0;
    if (p.segments) {
      p.segments.forEach((part, i) => put(part, i === 0, i === p.segments.length - 1));
      continue;
    }
    const gis = p.gis.slice().sort((a, b) => a - b);
    const head = p.head || 0, tail = p.tail || 0;
    if (!head || !tail) { put(gis, true, true); continue; }
    // 中间夹成分的短语：头尾各画一段，中间的空隙留白，朝空隙的一端直角收口（= 还没完）
    put(gis.slice(0, head), true, false);
    put(gis.slice(gis.length - tail), false, true);
  }
  for(const el of old.values())el.remove();
}

// ---- 高亮切片：单词/整句的底色画在 #hl 覆盖层上 ----
// 每个 token 取字形框（不含 .tk 的 padding），连续选中的 token 连成 run；
// run 内按行（top 差 < 4px）分段，段内相邻 token 以「前一个的右边缘 + 后一个的左边缘」的中线为界。
// 这样拼缝两侧共享同一条边、同一上下边，不会互相压住，也不会留缝。
// 布局只随文字或排版变化。缓存文档相对坐标，滚动与勾选共用同一套边界。
let geometry=null, readingLines=[];
function measureLines(){
  if(geometry || !(state.words.size || state.phrases.size || state.sentences.size))return;
  geometry=new Map();
  const origin=$('hl').getBoundingClientRect(),range=document.createRange(),lines=[];
  readingLines=lines;
  const lineHeight=parseFloat(getComputedStyle(docEl.querySelector('p')||docEl).lineHeight)||24;
  for(const [gi,el] of tokenSpans){
    range.selectNodeContents(el);
    const parts=[];
    geometry.set(gi,parts);
    for(const r of range.getClientRects()){
      if(r.width<.5 || r.height<.5)continue;
      const mid=(r.top+r.bottom)/2-origin.top;
      let line=lines.at(-1);
      if(!line || Math.abs(line.mid-mid)>lineHeight*.45){
        line={mid,h:0,items:[]};lines.push(line);
      }
      line.h=Math.max(line.h,Math.min(r.height,lineHeight-3));
      const part={gi,left:r.left-origin.left,right:r.right-origin.left,line};
      parts.push(part);line.items.push(part);
    }
  }
  const same=(a,b)=>a && b && a.sentence===b.sentence && a.paragraph===b.paragraph;
  lines.forEach((line,i)=>{
    const {items,mid,h}=line;
    line.top=lines[i-1]?(lines[i-1].mid+mid)/2:mid-lineHeight/2;
    line.bottom=lines[i+1]?(lines[i+1].mid+mid)/2:mid+lineHeight/2;
    items.forEach((r,j)=>{
      const prev=items[j-1],next=items[j+1],tokens=state.doc.tokens;
      const edge=(other,gap)=>{
        if(!other)return HL_PAD;
        if(same(tokens[r.gi],tokens[other.gi]))return gap/2;
        return Math.max(0,Math.min(HL_PAD,(gap-4)/2));
      };
      const lGap=r.left-prev?.right,rGap=next?.left-r.right;
      r.start=r.left-edge(prev,lGap);r.end=r.right+edge(next,rGap);
      r.outerL=r.start-(prev?Math.max(0,Math.min(3,lGap/2-(r.left-r.start)-.5)):3);
      r.outerR=r.end+(next?Math.max(0,Math.min(3,rGap/2-(r.end-r.right)-.5)):3);
      r.top=mid-h/2;r.bottom=mid+h/2;
    });
  });
}
function glyphRects(gi){return geometry?.get(gi)||[]}

function markRuns(gis) {
  const runs = [];
  let cur = null;
  for (const gi of gis.slice().sort((a, b) => a - b)) {
    const rects = glyphRects(gi);
    if (!rects.length) continue;
    const last = cur && cur[cur.length - 1];
    if (!last || gi !== last.gi + 1) { cur = []; runs.push(cur); }
    for (const rect of rects) cur.push({ gi, rect });
  }
  return runs;
}

function markSlices(run){
  const out=[];
  run.forEach(({rect:r,gi},i)=>{
    const same=k=>{
      const other=run[k]?.rect;
      if(!other || other.line!==r.line)return false;
      const a=state.doc.tokens[gi],b=state.doc.tokens[other.gi];
      return a.paragraph===b.paragraph && a.sentence===b.sentence;
    };
    if(r.end>r.start)out.push({gi,left:r.start,right:r.end,top:r.top,height:r.bottom-r.top,
      first:!same(i-1),last:!same(i+1)});
  });
  return out;
}

const SENT_R=10;
function sentenceLineRects(gis){
  const rows=new Map();
  for(const gi of gis)for(const r of glyphRects(gi)){
    const row=rows.get(r.line)||{left:Infinity,right:-Infinity,top:r.line.top,bottom:r.line.bottom};
    row.left=Math.min(row.left,r.outerL);row.right=Math.max(row.right,r.outerR);
    rows.set(r.line,row);
  }
  return [...rows.values()];
}

// 一行一行的矩形先对齐成一条：上边接下边，横向边界能对上的对齐
function sentRows(gis) {
  const rows = sentenceLineRects(gis).map((r) => ({
    l:r.left, r:r.right, t:r.top, b:r.bottom,
  }));
  for (let i = 1; i < rows.length; i++) {
    const y = (rows[i - 1].b + rows[i].t) / 2;
    rows[i - 1].b = y;
    rows[i].t = y;
  }
  // 两轮：一轮对齐会牵动相邻接缝，第二轮把由此产生的新的小差值也收掉
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1; i < rows.length; i++) {
      for (const side of ['l', 'r']) {
        const a = rows[i - 1][side], b = rows[i][side];
        const d = Math.abs(a - b);
        if (d === 0 || d > SENT_R * 2) continue;
        const v = side === 'l' ? Math.min(a, b) : Math.max(a, b);
        rows[i - 1][side] = v;
        rows[i][side] = v;
      }
    }
  }
  return rows;
}

// 把若干行矩形并成一个多边形：顶边从左到右，右边界一路向下（遇到台阶加一段横边），
// 底边从右到左，左边界一路向上（同样带台阶）
function sentPoints(rows) {
  const pts = [];
  const push = (x, y) => {
    const last = pts[pts.length - 1];
    if (last && Math.abs(last.x - x) < 0.01 && Math.abs(last.y - y) < 0.01) return;
    pts.push({ x, y });
  };
  push(rows[0].l, rows[0].t);
  push(rows[0].r, rows[0].t);
  for (let i = 0; i < rows.length; i++) {
    push(rows[i].r, rows[i].b);
    if (i + 1 < rows.length && Math.abs(rows[i + 1].r - rows[i].r) > 0.01) push(rows[i + 1].r, rows[i].b);
  }
  push(rows[rows.length - 1].l, rows[rows.length - 1].b);
  for (let i = rows.length - 1; i >= 0; i--) {
    push(rows[i].l, rows[i].t);
    if (i > 0 && Math.abs(rows[i - 1].l - rows[i].l) > 0.01) push(rows[i - 1].l, rows[i].t);
  }
  if (pts.length > 2) {
    const a = pts[0], b = pts[pts.length - 1];
    if (Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01) pts.pop();
  }
  return pts;
}

// 多边形 → 圆角路径：顺时针走，右转是外凸（正圆角），左转是内凹（负圆角）
function sentD(pts) {
  const n = pts.length;
  if (n < 3) return '';
  const corners = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    const ux = p.x - a.x, uy = p.y - a.y, vx = b.x - p.x, vy = b.y - p.y;
    const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
    if (lu < 0.01 || lv < 0.01) { corners.push(null); continue; }
    const cross = (ux * vy - uy * vx) / (lu * lv);
    // 三点共线（同一侧没有台阶）就是直边，不能收圆角，否则会画成半个圆
    const r = Math.abs(cross) < 0.001 ? 0 : Math.min(SENT_R, lu / 2, lv / 2);
    corners.push({
      in: { x: p.x - (ux / lu) * r, y: p.y - (uy / lu) * r },
      out: { x: p.x + (vx / lv) * r, y: p.y + (vy / lv) * r },
      r, convex: cross > 0.001,
    });
  }
  const f = (v) => v.toFixed(2);
  let d = '';
  let started = false;
  for (let i = 0; i < n; i++) {
    const c = corners[i];
    const p = pts[i];
    if (!c) {
      if (!started) { d += 'M' + f(p.x) + ',' + f(p.y); started = true; }
      else d += 'L' + f(p.x) + ',' + f(p.y);
      continue;
    }
    if (c.r <= 0.5) {
      if (!started) { d += 'M' + f(p.x) + ',' + f(p.y); started = true; }
      else d += 'L' + f(p.x) + ',' + f(p.y);
      continue;
    }
    if (!started) { d += 'M' + f(c.in.x) + ',' + f(c.in.y); started = true; }
    else d += 'L' + f(c.in.x) + ',' + f(c.in.y);
    d += 'A' + f(c.r) + ',' + f(c.r) + ' 0 0 ' + (c.convex ? 1 : 0) + ' ' + f(c.out.x) + ',' + f(c.out.y);
  }
  return d + 'Z';
}

function paintSentence() {
  const layer = document.getElementById('sent');
  if (!layer) return;
  if (!state.sentences.size){layer.firstElementChild?.remove();return}
  let index=0;
  const svg = layer.firstElementChild || document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'sent-svg');
  svg.setAttribute('width', String(docEl.offsetWidth));
  svg.setAttribute('height', String(docEl.offsetHeight));
  for (const s of state.sentences.values()) {
    const rows = sentRows(s.gis);
    if (!rows.length) continue;
    const path = svg.children[index++] || document.createElementNS('http://www.w3.org/2000/svg', 'path');
    const pts = sentPoints(rows);
    if (window.__FOLIO_DEBUG) window.__sentDump = { rows, pts };
    const shape=sentD(pts);
    if(path.getAttribute('d')!==shape)path.setAttribute('d',shape);
    if(!path.parentNode)svg.appendChild(path);
  }
  while(svg.childElementCount>index)svg.lastElementChild.remove();
  if(!svg.parentNode)layer.appendChild(svg);
}

// 被短语色条盖住的 token：这些词同时被选成单词时，单词色只占上半截，下半截让给短语色
function phraseCover() {
  const set = new Set();
  for (const p of state.phrases.values()) for (const gi of p.gis) set.add(gi);
  return set;
}

function paintMarks() {
  const layer = document.getElementById('hl');
  if (!layer) return;
  let index=0;
  const covered = phraseCover();
  // 把全部选中的词并起来再切 run：相邻两个词分属不同的词条时也要拼成一片，
  // 只在整片的头尾收圆角（否则每个词各自收圆角，交界处又会出现缺口）
  const wordGis = [];
  for (const w of state.words.values()) wordGis.push.apply(wordGis, w.gis);
  for (const run of markRuns(wordGis)) {
    for (const s of markSlices(run)) {
      const tk = spanOf(s.gi);
      if (!tk) continue;
      const half = covered.has(s.gi);
      // 窗口重排时复用现有切片，避免重建长文全部 DOM。
      let d=layer.children[index++];
      if(!d){d=document.createElement('div');d.className='hl-slice';layer.appendChild(d)}
      d.dataset.gi=s.gi;
      const t=state.doc.tokens[s.gi], w=state.words.get(t.base);
      const pc=pcOf(w ? positionOf(w,s.gi,t.pos) : t.pos),band=tk.dataset.band||'base';
      if(d.dataset.pc!==pc)d.dataset.pc=pc;
      if(d.dataset.band!==band)d.dataset.band=band;
      d.style.left = (s.left).toFixed(2) + 'px';
      d.style.top = (s.top).toFixed(2) + 'px';
      d.style.width = (s.right - s.left).toFixed(2) + 'px';
      d.style.height = (half ? s.height * HL_MID : s.height).toFixed(2) + 'px';
      const a = s.first ? HL_R : 0;
      const b = s.last ? HL_R : 0;
      // 与短语重叠时只画上半，底边是和短语接上的拼缝，不收圆角
      d.style.borderRadius = !half && s.first && s.last && !covered.has(s.gi+1) && !covered.has(s.gi-1)
        ? '999px' : half
        ? a + 'px ' + b + 'px 0 0'
        : [a,b,covered.has(s.gi+1)?HL_R:b,covered.has(s.gi-1)?HL_R:a].map(r=>r+'px').join(' ');
    }
  }
  while(layer.childElementCount>index)layer.lastChild.remove();
}

function paint() {
  if(!view.active || !docEl.clientWidth){view.repaint=true;return}
  if(view.entry && !geometry){view.reflow();return}
  measureLines();
  paintSentence();
  paintBands();
  paintMarks();
}

// 窗口缩放 / 字体就绪后字形位置会变，高亮切片与色条都要跟着重画
let paintFrame=0,observedSize;
function repaintMarks(){
  if(!view.active || !docEl.clientWidth || view.entry){view.repaint=true;return}
  geometry=null;
  paint();
  view.repaint=false;
}
function scheduleRepaint(){
  if(!view.active || view.signal.aborted){view.repaint=true;return}
  if(paintFrame)return;
  paintFrame=requestAnimationFrame(()=>{paintFrame=0;repaintMarks()});
}
function layoutChanged(){
  view.repaint=true;
  geometry=null;
  // Leave the last complete paint in place. During entry the paper is
  // transformed; only measure its final, unscaled bounds.
  if(view.active && !view.entry)scheduleRepaint();
}
view.reflow=layoutChanged;
view.settled=()=>{if(view.repaint)scheduleRepaint()};
document.fonts?.addEventListener('loadingdone',layoutChanged,{signal:view.signal});
view.listen(window,'pageshow',e=>{if(e.persisted)layoutChanged()});
// Observe the text box, not the browser chrome. Panning the visual
// viewport and resizing an unrelated panel should not invalidate glyphs.
if(typeof ResizeObserver==='undefined')view.listen(window,'resize',layoutChanged);
if(typeof ResizeObserver!=='undefined'){
  const sizes=new ResizeObserver(([entry])=>{
    if(!view.active || !entry.contentRect.width)return;
    const r=entry.contentRect;
    const previous=observedSize;
    observedSize=r;
    if(previous && r.width===previous.width && r.height===previous.height)return;
    // ResizeObserver runs after layout but before paint. Flush here so a
    // line wrap and its highlights hit the screen together.
    if(!previous && geometry && !view.repaint)return;
    cancelAnimationFrame(paintFrame);
    paintFrame=0;
    repaintMarks();
  });
  sizes.observe(docEl);
  view.signal.addEventListener('abort',()=>{
    sizes.disconnect();cancelAnimationFrame(paintFrame);
  },{once:true});
}

// 保留相对字号，换窗口尺寸后继续沿用原来的响应式基准。
mountReadingSize(()=>{
    // 二分定位当前第一行的词，字号改变后保持阅读位置。
    const top = scrollEl.getBoundingClientRect().top;
    let lo=0, hi=tokenSpans.size;
    while (lo<hi) {
      const mid = Math.floor((lo+hi)/2);
      if (spanOf(mid).getBoundingClientRect().bottom<=top) lo=mid+1;
      else hi=mid;
    }
    const anchor = scrollEl.scrollTop>0 && spanOf(lo);
    const before = anchor && anchor.getBoundingClientRect().top;
  return ()=>{
    if (anchor) scrollEl.scrollTop += anchor.getBoundingClientRect().top-before;
    scheduleRepaint();
  };
});
function toggleWord(base, gi, from, rel, direct = false) {
  if (!base) return;
  const cur = state.words.get(base);
  const inText = occurrencesOfBase(base);
  let added = false;
  // 从右栏联想加进来的词本来不在正文里，点文中同名词时应该「升格」成正文词，而不是取消
  if (cur && (!cur.gis.length || cur.via) && gi != null && inText.length) {
    cur.gis = inText;
    cur.via = null; // 进了正文就是根，不再挂在联想父节点下
    AI.forced.delete(base);
    cur.gi = gi;
    delete cur.contextSense;
    delete cur.restoredOn;
    delete cur.previousGloss;
    const t = state.doc.tokens[gi];
    if (t && t.pos !== '?') cur.pos = t.pos;
    remember('w', base);
    added = true;
  } else if (cur && gi != null && gi !== (cur.gi ?? cur.gis[0])) {
    // 同一原形在别处再次出现时切换语境，再点同一位置取消。
    AI.forced.delete(base);
    switchOccurrence(cur,gi,state.doc.tokens[gi].pos);
    remember('w', base);
    added = true;
  } else if (cur) {
    AI.forced.delete(base);
    state.words.delete(base);
    forget('w', base);
    if (isFocused('w', base)) state.focus = null;
  } else {
    const t = gi == null ? null : state.doc.tokens[gi];
    const pos = (t && t.pos !== '?') ? t.pos : (dict ? dict.posOf(base) : null);
    state.words.set(base, { base, pos, gi, gis: inText, via: from ? { rel: rel || 'r', from } : null });
    remember('w', base);
    added = true;
  }
  if(practice && added)preparePracticeWord(state.words.get(base));
  lightKey = added && direct ? base : '';
  if (added) setFocus('w', base);
  paint();
  renderRail(added && gi != null ? { kind: 'w', key: base, offset: 0 } : undefined);
  // 上下分栏新增词条时原文区可能变矮，只在点击处被遮住时滚动必要的距离。
  const token = added && gi != null && spanOf(gi);
  if (token) {
    const overflow = token.getBoundingClientRect().bottom - scrollEl.getBoundingClientRect().bottom;
    if (overflow > 0) scrollEl.scrollTop += Math.ceil(overflow);
  }
  queueDraftSave();
}

function toggleSentence(sent) {
  if (!sent) return;
  let added = false;
  if (state.sentences.has(sent.key)) {
    state.sentences.delete(sent.key);
    AI.pendingS.delete(sent.key);AI.pendingT.delete(sent.key);
    forget('s', sent.key);
    if (isFocused('s', sent.key)) state.focus = null;
  } else {
    state.sentences.set(sent.key, sent);
    remember('s', sent.key);
    added = true;
    sentenceJob(queueTranslate(sent));
  }
  if (added) setFocus('s', sent.key);
  paint(); renderRail();
  if (added) railTo('s', sent.key);
  queueDraftSave();
}

// Animate the row's actual height so sticky headings, nested words and hit
// testing follow the visible layout. Measure only the changed rows at rest.
const rowMotion=new Map();
const quietRows=matchMedia('(prefers-reduced-motion: reduce)');
let rowFrame=0;
function releaseRow(row){
  row.style.removeProperty('height');
  row.classList.remove('rail-moving');
  rowMotion.delete(row);
}
function stopRows(){
  cancelAnimationFrame(rowFrame);
  rowFrame=0;
  for(const row of rowMotion.keys())releaseRow(row);
}
function stepRows(now){
  rowFrame=0;
  for(const [row,m] of rowMotion){
    if(!row.isConnected || !view.active){releaseRow(row);continue}
    advanceSpring(m,m.end,Math.max(0,(now-m.last)/1000),.32,.18);
    m.last=now;
    if(Math.abs(m.x-m.end)<.2 && Math.abs(m.v)<5){
      releaseRow(row);
    }else{
      row.style.height=m.x+'px';
    }
  }
  if(rowMotion.size)rowFrame=requestAnimationFrame(stepRows);
}
// The action strip belongs to a deliberate list tap. A focus from the
// manuscript can still highlight the row without exposing its controls.
let openActions=null;
const touchList=()=>document.documentElement.dataset.input==='touch';
function placeActions(row,on){
  if(!row || row.dataset.kind==='s')return;
  const strip=row.querySelector(':scope > .g > .acts,:scope > .acts');
  if(!strip)return;
  const open=on && touchList() && openActions?.kind===row.dataset.kind && openActions.key===row.dataset.key;
  row.toggleAttribute('data-actions',open);
  if(open)row.querySelector(':scope > .g').after(strip);
  else if(strip.parentNode===row)row.querySelector(':scope > .g').append(strip);
}
function restoreActions(){
  const row=railScrollEl.querySelector('li.on[data-kind]');
  if(!row || !isFocused(row.dataset.kind,row.dataset.key))openActions=null;
  placeActions(row,true);
}
view.listen(document,'folio-input',restoreActions);
function toggleRow(row,on,animate=true){
  if(!row)return;
  if(row.classList.contains('on')===on && !(on && touchList() && openActions && !row.hasAttribute('data-actions')))return;
  const moving=rowMotion.get(row);
  const play=animate && !railMini && !quietRows.matches && view.active;
  const height=()=>parseFloat(getComputedStyle(row).height);
  const start=play?height():0;
  if(moving)releaseRow(row);
  row.classList.toggle('on',on);
  placeActions(row,on);
  if(row.dataset.kind==='s'){
    const sentence=state.sentences.get(row.dataset.key);
    if(sentence){
      const template=document.createElement('template');
      template.innerHTML=sentCard(sentence,!on);
      const card=template.content.firstElementChild;
      row.className=card.className;
      row.replaceChildren(...card.childNodes);
    }
  }
  if(!play)return;
  const end=height();
  if(!Number.isFinite(start+end) || Math.abs(end-start)<.5)return;
  rowMotion.set(row,{x:start,v:moving?.v||0,end,last:performance.now()});
  row.style.height=start+'px';
  row.classList.add('rail-moving');
  if(!rowFrame)rowFrame=requestAnimationFrame(stepRows);
}
view.listen(window,'resize',stopRows);
view.listen(quietRows,'change',stopRows);
view.signal.addEventListener('abort',stopRows,{once:true});

function focusEntry(kind, key, clicked = null) {
  const previous = railScrollEl.querySelector('li[data-kind].on');
  const anchor = clicked?.getBoundingClientRect().top;
  const fromMini = railMini;
  if (railMini) setRailMini(false);
  lightKey = clicked && kind === 'w' ? key : '';
  setFocus(kind, key);
  refreshLight();

  const bag = kind === 'w' ? state.words : kind === 'p' ? state.phrases : state.sentences;
  const e = bag.get(key);
  if(clicked){
    if(previous!==clicked)toggleRow(previous,false,!fromMini);
    toggleRow(clicked,true,!fromMini);
    if(fromMini)railScrollEl.scrollTop+=clicked.getBoundingClientRect().top-anchor;
  }else{
    renderRail();
    railTo(kind,key);
  }
  if (!e || !e.gis.length) return;
  const el = spanOf(activeGi(e));
  if (!el) return;
  const bounds = scrollEl.getBoundingClientRect();
  const token = el.getBoundingClientRect();
  if (!clicked || token.top < bounds.top || token.bottom > bounds.bottom) {
    scrollEl.scrollTo({
      top: scrollEl.scrollTop + token.top - bounds.top + (token.height - bounds.height) / 2,
      behavior: 'smooth',
    });
  }
  el.classList.remove('pulse');
  void el.offsetWidth;
  el.classList.add('pulse');
}

// 词库释义优先；词库没有的（ECDICT 未收录）才轮到 AI 补的那条
function dictGloss(w) {
  if (!dict || !w.base) return '';
  const raw = dict.gloss(w.base, 18, w.pos);
  return raw.replace(/^(?:vt|vi|v|n|a|adj|ad|adv|prep|conj|pron|num)\.\s*/i, '');
}

// 选词台把义项全部摊开：这里只负责「选哪些词」，要不要考第 3 条义项留到考查编辑器再定。
// 确认语境义后仅默认勾选首项，其余沿用前两条。
function senseOf(w) {
  const pos = w.pos && w.pos !== '?' ? w.pos : null;
  const fromDict = () => {
    const picked = review?.local(w);
    if (picked) return { ...picked, shown:picked.items, ai:picked.source==='ai', more:0, open:true };
    if (!dict || !dict.has(w.base)) return null;
    const s = dict.senses(w.base, { pos, limit: 99 });
    if (!s.items.length) return null;
    return {
      source: !w.gis.length ? "dictionary" : undefined, abbr: s.abbr || posZh(w.pos), pos: s.pos || w.pos || '',
      shown: s.items, items: s.items, more: 0, open: true, ai: false,
    };
  };
  const fromAi = () => {
    if (review?.rowFor(w) && !AI.forced.has(w.base)) return w.previousGloss || null;
    const a = AI.gloss.get(w.base);
    if (!a || !a.zh) return null;
    const items = a.zh.split(/[；;]/).map(x=>x.trim()).filter(Boolean);
    return { abbr: posZh(a.pos || w.pos), pos: a.pos || w.pos || '', shown: items, items, more: 0, open: true, ai: true, source:w.gis.length ? 'ai' : 'dictionary' };
  };
  // 点过 👎 的词：AI 重答的那条优先，否则重做的结果被词库挡着，用户看不到变化
  const hit = AI.forced.has(w.base) ? (fromAi() || fromDict()) : (fromDict() || fromAi());
  return hit || { abbr: posZh(w.pos), pos: w.pos || '', shown: [], items: [], more: 0, open: true, ai: false };
}

function glossOf(w) {
  const s = senseOf(w);
  return { zh: s.shown.join('；'), ai: s.ai };
}

// 从句和考点分别分段。考点只画线，不能把同一从句切成零散的色块。
function markedSentence(text, clauses, points) {
  const marks = segmentMarks(text, {points});
  return segmentMarks(text, {clauses}).map(part => {
    const end = part.start + part.text.length;
    if (part.cls.startsWith('mk ')) {
      return '<span class="' + part.cls + '"><i class="tri"></i>' + esc(part.text) + '</span>';
    }
    const content = marks.map(mark => {
      const a = Math.max(part.start, mark.start);
      const b = Math.min(end, mark.start + mark.text.length);
      if (b <= a) return '';
      const fragment = esc(text.slice(a,b));
      return mark.cls ? '<span class="' + mark.cls + '">' + fragment + '</span>' : fragment;
    }).join('');
    return part.cls && part.text.trim() ? '<span class="' + part.cls + '">' + content + '</span>' : content;
  }).join('');
}

function grammarLabels(clauses, points) {
  const groups = new Map();
  function add(name, cls, explain) {
    const key = cls + ':' + name;
    if (!groups.has(key)) groups.set(key, {name,cls,count:0,hints:new Set()});
    const group = groups.get(key);
    group.count++;
    if (explain) group.hints.add(explain);
  }
  for (const c of clauses) add(c.type, 's-' + c.cls, c.explain);
  for (const p of points) add(p.type || GRAMMAR_CATS[p.cat] || '考点', 'g-' + p.cat, p.explain);
  return [...groups.values()].map(g => ({
    label:g.name + (g.count > 1 ? ' ×' + g.count : ''), cls:g.cls, hint:[...g.hints].join(' / ')
  }));
}

// 句子卡片：从句底色 + 标记词三角 + 类型/先行词小标签（对照 PDF 第 9 页右栏）
function sentCard(s, compact) {
  const g = AI.grammar.get(s.key);
  const zh = AI.tr.get(s.key);
  const zhLine = zh
    ? '<div class="sent-zh">' + esc(zh) + '</div>'
    : AI.pendingT.has(s.key) ? '<div class="sent-zh pending">译文中…</div>' : '';
  const clauseList = (g && g.clauses) || [];
  const pointList = (g && g.points) || [];
  const labels = grammarLabels(clauseList, pointList);
  if (compact || !g || (!labels.length && !g.note && !Object.values(g.main || {}).some(Boolean))) {
    const names = labels.map(group => group.label);
    const label = g
      ? (names.length ? names.join(' / ') : '未标出考点')
      : AI.pendingS.has(s.key) ? '分析中…' : AI.missS.has(s.key) ? '未能标注' : '语法待标注';
    return '<li class="sent compact' + (isFocused('s', s.key) ? ' on' : '') + '" data-kind="s" data-key="' + esc(s.key) + '">' +
      '<span class="w">' + esc(s.text) + '</span>' +
      '<span class="g"><b class="empty">' + esc(label) + '</b>' + acts('s', s.key) + '</span>' + zhLine + '</li>';
  }
  const body = markedSentence(s.text, clauseList, pointList);
  const chips = labels.map(group => '<span class="chip ' + group.cls + '" title="' + esc(group.hint) + '">' +
    esc(group.label) + '</span>').join('');
  const ants = [...new Set(clauseList.map(c => c.antecedent).filter(Boolean))]
    .map(word => '<span class="chip dim">先行词 ' + esc(word) + '</span>').join('');
  const notes = [...new Set([
    ...(g.note ? ['<li>' + esc(g.note) + '</li>'] : []),
    ...clauseList.filter(c => c.explain).map(c => '<li>' + esc(c.explain) + '</li>'),
    ...pointList.filter(p => p.explain).map(p => '<li><b class="pt-cat g-' + p.cat + '">' +
      esc(GRAMMAR_CATS[p.cat] || '考点') + '</b> ' + esc(p.explain) + '</li>')
  ])].join('');
  const mainBits = [g.main?.subj, g.main?.verb, g.main?.obj].filter(Boolean).map(esc).join(' · ');
  return '<li class="sent' + (isFocused('s', s.key) ? ' on' : '') + '" data-kind="s" data-key="' + esc(s.key) + '">' +
    '<div class="sent-body">' + body + '</div>' +
    zhLine +
    '<div class="sent-chips">' + chips + ants + '</div>' +
    (notes ? '<ul class="sent-notes">' + notes + '</ul>' : '') +
    (mainBits ? '<div class="sent-main">主干：' + mainBits + '</div>' : '') +
    '<div class="sent-foot">' + acts('s', s.key) + '</div>' +
  '</li>';
}

// 相近词：近义 / 同族 / 反义 / 相关，点一下就加入选中（不在正文里的也能加）
const REL_GROUPS = [['s', '近义'], ['f', '同族'], ['a', '反义'], ['r', '相关']];
const REL_LABEL = { s: '近义', f: '同族', a: '反义', r: '相关' };
// 由词延伸出去的层级：0 是正文词/自动标注的根，1 是它延伸出来的，依次往下
const MAX_REL_DEPTH = 3;

function depthOfWord(base) {
  let d = 0;
  let cur = state.words.get(base);
  const seen = new Set([base]);
  while (cur && cur.via && state.words.has(cur.via.from) && !seen.has(cur.via.from)) {
    seen.add(cur.via.from);
    cur = state.words.get(cur.via.from);
    d++;
  }
  return d;
}
function relRows(base) {
  const e = REL[base];
  if (!e) return '';
  const deep = depthOfWord(base) >= MAX_REL_DEPTH;
  const out = [];
  for (const [k, label] of REL_GROUPS) {
    const list = e[k];
    if (!list || !list.length) continue;
    const chips = list.map((x) => {
      const on = state.words.has(x);
      const stop = deep && !on; // 已经到第四层，再往下打印就挤成一团
      return '<button class="rw" data-rel="' + esc(x) + '" data-g="' + k + '"' +
        (on ? ' data-on="1"' : '') + (stop ? ' disabled' : '') +
        ' title="' + esc(stop ? '已经到第 ' + (MAX_REL_DEPTH + 1) + ' 层，再往下打印就挤了' : label + '：' + x) + '">' +
        esc(x) + '</button>';
    }).join('');
    out.push('<div class="rel-g"><span class="rel-k k-' + k + '">' + label + '</span>' + chips + '</div>');
  }
  return out.join('');
}

// 分号跟随前一义项，换行时下一义项从释义列起点开始。
function glossParts(items, contextual = false) {
  const parts = items.flatMap(t => String(t).split(/[;；]/)).map(t => t.trim()).filter(Boolean);
  return parts.map((part, i) => {
    const value = contextual && i === 0 ? '<strong class="context-first">' + esc(part) + '</strong>' : esc(part);
    return '<span class="sense">' + value + (i + 1 < parts.length ? '；' : '') + '</span>';
  }).join('');
}

function reviewTargets(w){
  if(w.gis.length<2)return [w];
  if(!w.targets)w.targets=w.gis.map(gi=>({
    base:w.base,gi,gis:[gi],
    get contextSense(){return gi===activeGi(w)?w.contextSense:w.occurrenceSenses?.[gi]},
    set contextSense(value){
      (w.occurrenceSenses??={})[gi]=value;
      if(gi===activeGi(w))w.contextSense=value;
    }
  }));
  return w.targets;
}
function knowledgeFor(w,s){
  if(!w.localChecked){
    for(const target of reviewTargets(w))review?.local(target);
    w.lines=commonLines(dict,w);

    w.localChecked=true;
  }
  w.knowledge=collect(w,s,w.lines);
  return w.knowledge;
}
function wordCard(w, children) {
  const s = senseOf(w);
  w.resolvedPos=normalizePos(s.pos)||normalizePos(s.abbr)||normalizePos(w.pos)||'?';
  rememberSense(w,{...s,pos:w.resolvedPos});
  const depth = depthOfWord(w.base);
  const via = w.via && state.words.has(w.via.from) ? w.via : null;
  const groups=senseGroups(knowledgeFor(w,s),activeGi(w));
  const posLabel=(pos,label)=>'<b class="pc-'+pcOf(pos)+'">'+esc(label||posZh(pos)||pos||'词性')+'</b>';
  const correct='<button class="pos-choice" type="button" title="更正当前用法" aria-label="'+esc(w.base)+' 更正当前用法">'+posLabel(w.resolvedPos,s.abbr)+'</button>';
  let sub=groups.map(({pos,rows})=>{
    const label=pos===w.resolvedPos?correct:posLabel(pos);
    const meanings=rows.map((r,i)=>{
      const text=esc(r.definition);
      return '<span class="sense">'+(r.isContextual?'<strong class="context-first">'+text+'</strong>':text)+(i+1<rows.length?'；':'')+'</span>';
    }).join('');
    return '<span class="pos-group">'+label+'<span class="zh">'+meanings+'</span></span>';
  }).join('');
  if(!sub)sub='<span class="pos-group">'+correct+'<span class="empty">'+(AI.pendingG.has(w.base)?'补释义中…':'待补释义')+'</span></span>';
  if (!s.source && w.gis.length) sub += '<button type="button" class="sense-pending" title="核对当前原句">待确认</button>';
  const outside = w.gis.length ? '' : '<i class="rel-tag" title="不在本文中，由相近词联想加入">联想</i>';
  // 词频符号：挂在单词右上角，纸面清单里同一个符号，两边对得上
  const mark = sig(paperBand(w.base));
  const rel = relRows(w.base);
  const tags = dict ? dict.tagsOf(w.base) : [];
  const tagline = tags.length
    ? '<div class="tagline">' + tags.map((code) =>
        '<i class="etag" data-exam="' + esc(code) + '" title="' + esc((EXAM_LABEL[code] || code) + '词表') + '">' +
        esc(EXAM_SHORT[code] || code) + '</i>').join('') + '</div>'
    : '';
  // 由哪个词、哪一类关系延伸来的，第几层 —— 打印时靠这行和缩进看出从属
  const origin = via
    ? '<div class="via"><span class="k k-' + via.rel + '">' + esc(REL_LABEL[via.rel] || '相关') + '</span>' +
      '<span>由 <b>' + esc(via.from) + '</b> 延伸 · 第 ' + (depth + 1) + ' 层</span></div>'
    : '';
  return '<li class="word' + (isFocused('w', w.base) ? ' on' : '') + '" data-kind="w" data-pc="' + pcOf(w.resolvedPos) + '" data-key="' + esc(w.base) + '" data-depth="' + depth + '">' +
    '<span class="w">' + esc(w.base) + mark + outside + '</span>' +
    '<span class="g">' + sub + acts('w', w.base) + '</span>' +
    tagline +
    origin +
    (rel ? '<div class="rel">' + rel + '</div>' : '') +
    (children ? '<ul class="sub">' + children + '</ul>' : '') +
  '</li>';
}

function item(kind, key, title, sub, meta) {
  return '<li class="' + (isFocused(kind, key) ? 'on' : '') + '" data-kind="' + kind + '" data-key="' + esc(key) + '">' +
    '<span class="w">' + esc(title) + '</span>' +
    '<span class="g">' + sub + acts(kind, key) + '</span>' +
  '</li>';
}

// 篮子：收起时是一个方块加数字；展开成圆角矩形，左边列出已选的词、短语、句子。
// 点一条＝右栏只显示那一条，和纸上直接点词是同一个动作。
function renderBasket(words, phrases, sents) {
  const total = words.length + phrases.length + sents.length;
  const badge = $('badge');
  if (badge) { badge.textContent = String(total); badge.hidden = total === 0; }
  const totalEl = $('bk-total');
  if (!totalEl) return;
  totalEl.textContent = words.length + ' 词 · ' + phrases.length + ' 短语 · ' + sents.length + ' 句';
}

// 右栏永远把三类全摊开：词、短语、句各按原文里第一次出现的位置排，联想词挂在父词下面。
// 选中/点到的那一条只多展开细节（.on），其余行保持紧凑——不再有「只看一条」的过滤。
const byFirstAppear = (a, b) => firstGi(a) - firstGi(b);

// 重建列表时，屏幕上方的词条可能增删或因补释义改变高度。
// 记住首个可见词条相对滚动区的位置，列表在最顶部时保持从标题开始。
function railAnchor() {
  if (!railScrollEl.scrollTop) return null;
  const viewport = railScrollEl.getBoundingClientRect();
  const rows = railScrollEl.querySelectorAll('li[data-kind]');
  for (const row of rows) {
    const rect = row.getBoundingClientRect();
    if (rect.top >= viewport.bottom) break;
    if (rect.bottom <= viewport.top + 1 || !rect.height) continue;
    const children = row.querySelector(':scope > .sub');
    if (children && children.getBoundingClientRect().top <= viewport.top + 1) continue;
    const { kind, key } = row.dataset;
    // 滚动距离可能被浏览器取整，补位时也要把不足一像素的误差视作贴顶。
    const distance = rect.top - viewport.top;
    const offset = Math.abs(distance) <= 1 ? 0 : distance;
    // 顶部词条被取消时，让原来紧随其后的单词接替它，不依赖被删行的高度。
    if (kind === 'w' && !state.words.has(key)) {
      const words = [...rows].filter(el => el.dataset.kind === 'w');
      const next = words.slice(words.indexOf(row) + 1).find(el => state.words.has(el.dataset.key));
      return next ? { kind, key: next.dataset.key, offset: Math.max(0, offset) } : null;
    }
    return { kind, key, offset };
  }
  return null;
}

const welcome = $('welcome');
function greet() {
  const hour = new Date().getHours();
  $('greeting').textContent = hour < 5 || hour >= 18 ? 'Good evening!' : hour < 12 ? 'Good morning!' : 'Good afternoon!';
}
view.listen(window,'focus',()=>{if(!welcome.hidden)greet()});
function decorateWelcome() {
  const active = state.doc.text === greetingText;
  welcome.hidden = $('preview-link').hidden = $('practice-translation').hidden = !active;
  $('return-link').hidden = state.doc.text !== storyText;
  if (!active) return;
  greet();
  const token = docEl.querySelector('[data-base="pencil"]');
  if (!token) return;
  const button = document.createElement('button');
  button.id='welcome-pencil';
  button.type='button';
  button.setAttribute('aria-label','添加英文文本');
  button.append($('swap').querySelector('svg').cloneNode(true));
  button.onclick = e=>{e.stopPropagation();openTextEditor(true)};
  token.before(button);
  window.dispatchEvent(new Event('folio-welcome-ready'));
}
function loadExample(long=false) {
  draftHistId='';
  historyDrawer.setCurrent('');
  const payload=sampleArticle(long);
  boot(payload.source,undefined,true);
  for(const word of payload.words){
    const token=state.doc.tokens.find(t=>t.kind==='word' && t.text.toLowerCase()===word.base);
    if(!token)continue;
    word.base=token.base;
    word.gi=token.gi;
    word.occurrenceSenses=Object.fromEntries(occurrencesOfBase(token.base).map(gi=>[gi,{pos:word.pos,abbr:word.abbr,items:word.items,source:'manual'}]));
  }
  applyPayload(payload,{announce:false,skipBoot:true});
  railScrollEl.scrollTop=0;
}
// 同一选词台内来回预览时保留手动增删、语境义和滚动位置。
const examples = new Map();
function switchExample(long) {
  if (view.loading || entering || !view.active) return;
  examples.set(state.doc.text, snapshotDraft());
  const draft = examples.get(long ? storyText : greetingText);
  flipTo(() => {
    if (draft) restoreDraft(draft);
    else loadExample(long);
  });
  saveDraftNow();
}
function preparePracticeWord(w){
  const sense=practiceSense(w.base);
  if(!sense)return;
  w.pos=sense.pos;
  w.contextSense=sense;
  w.occurrenceSenses=Object.fromEntries(w.gis.map(i=>[i,sense]));
}
function beginPractice(){
  if(practice || view.loading || entering || !view.active)return;
  const previous=snapshotDraft(), sample=sampleArticle(true);
  const wasFollowing=following;
  const text='Mira’s Notebook\n\n'+storyText;
  const habit=sample.words.find(w=>w.base==='habit');
  const phrase=sample.phrases.find(p=>p.text==='a handful of');
  const sentence=sample.sentences[0];
  const ranges={};
  const getRange=str=>{
    const start=text.indexOf(str);
    return state.doc.tokens.filter(t=>t.start>=start && t.start<start+str.length && t.kind!=='punct').map(t=>t.gi);
  };
  const src=$('src');
  clearTimeout(draftTimer);
  clearTimeout(aiTimer);
  dismissNotice();
  practice=startPractice({
    story:()=>switchExample(true),
    ranges,count:()=>state.words.size,
    word(){
      const gi=ranges.word[0];
      toggleWord(state.doc.tokens[gi].base,gi,null,null,true);
    },
    pick(gis,task){
      routeSelection(gis);
      if(picker.open){
        $('picker-status').textContent=task==='phrase'?'保留三个词，点「收录短语」':'点「选择全句」收录完整句子';
        $('picker-save').hidden=task==='sentence';
        $('picker-sentence').hidden=task==='phrase';
      }
    },
    sentence(){toggleSentence(sentenceAt(ranges.sentence[0]))},
    open(){setFrequency(true)},
    close(){setFrequency(false)},
    filter(){applyAuto(new Set(BAND_ORDER))},
    edit(){
      editMode='practice';
      editPanel.hidden=false;scrollEl.hidden=true;
      setEditorTools(true);
      src.contentEditable='false';
      editor.write(text,[1]);src.scrollTop=0;
      editBar.querySelector('[data-level="1"]').setAttribute('aria-pressed','true');
      editBar.querySelector('[data-level="0"]').setAttribute('aria-pressed','false');
    },
    subtitle(){
      editor.write(text,[2]);src.scrollTop=0;
      for(const btn of editBar.querySelectorAll('[data-level]'))btn.setAttribute('aria-pressed',String(btn.dataset.level==='2'));
    },
    confirm(){
      state.sourceStyles=[2];applySourceStyles();
      src.contentEditable='true';endEdit();scrollEl.scrollTop=0;
    },
    finish(){
      if(picker.open)closePicker();
      if(frequency.open)setFrequency(false);
      if(editMode==='practice'){src.contentEditable='true';endEdit()}
      document.documentElement.removeAttribute('data-practice');
      window.dispatchEvent(new Event('folio-practice'));
      setRailMini(false);
      restoreDraft(previous);
      practice=null;
      if(wasFollowing)setFollowing(true);
      scheduleRepaint();
      $('read-preview').focus({preventScroll:true});
    }
  });
  document.documentElement.setAttribute('data-practice','');
  window.dispatchEvent(new Event('folio-practice'));
  setRailMini(false);
  boot(text,undefined,true,[1]);
  // Seed the list with one example of each kind, leaving the exercise targets untouched.
  applyPayload({...sample,words:sample.words.filter(w=>w.base==='bank'),
    phrases:sample.phrases.slice(0,1),sentences:sample.sentences.slice(1)},
    {skipBoot:true,announce:false});
  ranges.word=getRange(habit.base);
  ranges.phrase=getRange(phrase.text);
  ranges.sentence=getRange(sentence.text);
  practice.phrase=phrase;
  const sent=sentenceAt(ranges.sentence[0]);
  AI.grammar.set(sent.key,normalizeGrammar(sentence.grammar,sent.text));
  AI.tr.set(sent.key,sentence.zh);
  railScrollEl.scrollTop=0;
  practice.start();
}
$('read-preview').onclick=$('practice-zh').onclick=$('practice-translation').onclick=beginPractice;

$('back-welcome').onclick = () => switchExample(false);

function renderRail(anchor = railAnchor()) {

  const words = [...state.words.values()].sort(byFirstAppear);
  const phrases = [...state.phrases.values()].sort(byFirstAppear);
  const sents = [...state.sentences.values()].sort(byFirstAppear);


  renderBasket(words, phrases, sents);

  // 词按「延伸层级」排成树：根是正文/自动标注的，子节点是点联想加进来的
  const kids = new Map();
  for (const w of words) {
    if (!w.via || !state.words.has(w.via.from)) continue;
    if (!kids.has(w.via.from)) kids.set(w.via.from, []);
    kids.get(w.via.from).push(w.base);
  }
  const roots = words.filter((w) => !w.via || !state.words.has(w.via.from)).map((w) => w.base);
  const treeHtml = (bases, seen) => bases.map((b) => {
    const w = state.words.get(b);
    if (!w || seen.has(b)) return '';
    const next = new Set(seen);
    next.add(b);
    return wordCard(w, treeHtml(kids.get(b) || [], next));
  }).join('');

  clearPreview();
  $('words').innerHTML = treeHtml(roots, new Set());
  selectedPositions = words.flatMap(w => w.gis).sort((a,b) => a-b);
  stopFollowingMotion();
  if(!practice && view.active && state.doc)approval(usageId,JSON.stringify([words.map(w=>[w.base,activeGi(w),w.knowledge?.map(s=>[s.pos,s.definition,s.occurrenceIds])]),phrases.map(p=>[phraseKey(p),p.zh]),sents.map(s=>[s.key,AI.tr.get(s.key)])]));
  // Position and frequency stay intact when only the contextual POS changes.
  for(const slice of $('hl').children){
    const gi=Number(slice.dataset.gi), t=state.doc.tokens[gi];
    const w=t && state.words.get(t.base);
    if(!w)continue;
    const pc=pcOf(positionOf(w,gi,t.pos));
    if(slice.dataset.pc!==pc)slice.dataset.pc=pc;
    const token=spanOf(gi);
    if(token && token.dataset.pc!==pc)token.dataset.pc=pc;
  }
  refreshLight();

  const P = phrases.map((p) => {
    const sub = p.zh ? glossParts([p.zh])
      : phrasePending(p) ? '<span class="empty pending">正在判断语境义…</span>'
      : '<span class="empty">待确认语境义</span>';
    return { key: phraseKey(p), title: p.text, sub };
  });
  $('phrases').innerHTML = P.length
    ? P.map((r) => item('p', r.key, r.title, r.sub)).join('')
    : '';

  $('sentences').innerHTML = sents.length
    ? sents.map((s) => sentCard(s, !isFocused('s', s.key))).join('')
    : '';

  for (const id of ['sec-w', 'sec-p', 'sec-s']) {
    const el = $(id);
    if (el) el.classList.toggle('on', Boolean(el.querySelector('li')));
  }

  restoreActions();
  railScrollEl.style.removeProperty('--word-top');
  if (anchor) {
    const row = [...railScrollEl.querySelectorAll('li[data-kind]')].find(el =>
      el.dataset.kind === anchor.kind && el.dataset.key === anchor.key);
    if (row) {
      const offset = row.getBoundingClientRect().top - railScrollEl.getBoundingClientRect().top;
      const top = Math.max(0, railScrollEl.scrollTop + offset - anchor.offset - (anchor.offset===0?railHead():0));
      if (anchor.kind === 'w' && anchor.offset === 0) {
        railScrollEl.style.setProperty('--word-top', Math.ceil(top) + 'px');
      }
      railScrollEl.scrollTo({ top, behavior: 'instant' });
    }
  }
  syncRailTitle();
  if(!practice && view.active && !leaving){review?.schedule();clearTimeout(aiTimer);aiTimer=setTimeout(queueAi,0)}
}

// ---- 默认标注：按当前「词频来源」分档，四档互斥 + 一档词频表外，档位可多选叠加 ----
// 来源在 public/freq-sources.js 注册：现在有「通用」（wordfreq zipf）与「高考」（2010–2024 真题四等分）。
// 换来源时整套 Level 含义都变了，所以切换会清空已选内容（见 requestSource）。
const MODES = new Set(['base', 'low', 'mid', 'high', 'out']);
// 档位名一律 Level 0–4：0–3 是当前来源里从高到低四等分，Level 4 是来源词表里没有的词（默认不圈）。
// 各档的具体含义随来源变化，写在来源定义的 bandDesc 里。
const BAND_NAME = { base: 'Level 0', low: 'Level 1', mid: 'Level 2', high: 'Level 3', out: 'Level 4' };
const BAND_ORDER = ['base', 'low', 'mid', 'high', 'out'];
const BAND_MARK = { base: '0', low: '1', mid: '2', high: '3', out: '*' };
// 功能词不进清单：代词、限定词、介词、连词、助动词、情态词、关系词、数词
const FUNCTION_POS = new Set(['pron', 'det', 'prep', 'conj', 'aux', 'modal', 'rel', 'num']);
// 专名也不进：拿人名、地名当生词背没有意义
const SKIP_POS = new Set(['np']);

function activeSource() {
  return freqSource(state.freq) || freqSource('gaokao');
}

// 纸面符号与右栏词频行都按当前来源算：同一篇文章换来源，0/1/2/3/* 会整体换一套含义
function paperBand(base) {
  const src = activeSource();
  if (src) return src.band(base);
  return dict ? dict.bandOf(base) : null;
}

function wordBand(base) {
  if (!dict) return null;
  return paperBand(base);
}

function freqOf(base) {
  const src = activeSource();
  return src ? src.freqOf(base) : null;
}

function bandOfToken(t) {
  if (!dict || !t || t.kind !== 'word') return null;
  if (FUNCTION_POS.has(t.pos) || SKIP_POS.has(t.pos)) return null;
  return wordBand(t.base);
}

const bandLabel = (set) => BAND_ORDER.filter((b) => set.has(b)).map((b) => BAND_NAME[b]).join('、');

// 档位按钮是多选：点一档加一档，点第二下撤掉；「关」表示一档都不选
// 档位是区间不是单点：选中的几档在条上连成一段
function bandRange() {
  const idx = BAND_ORDER.map((b, i) => (state.bands.has(b) ? i : -1)).filter((i) => i >= 0);
  return idx.length ? [Math.min(...idx), Math.max(...idx)] : null;
}

function syncSeg() {
  const r = bandRange();
  drawRange(r?.[0]??-1,r?.[1]??-1);
  levelRail.setRange(r ? r[0] : -1, r ? r[1] : -1);
  const src = activeSource();
  const nameEl = $('level-src-name');
  if (nameEl) nameEl.textContent = src ? src.label : '';
  const srcBtn = $('level-src');
  if (srcBtn) srcBtn.title = '换词频来源' + (src && src.hint ? '：' + src.hint : '');
  const clear = $('level-clear');
  if (clear) clear.disabled = !state.bands.size && !state.words.size;
  const hit = $('level-hit');
  if (hit) {
    hit.setAttribute('aria-valuenow', String(r ? r[0] : 0));
    hit.setAttribute('aria-valuetext', state.bands.size ? bandLabel(state.bands) : '关');
  }
}

// 换来源：清空已选内容，避免两套档位混在一起。真正的清空在这里，确认框只是先问一句。
let pendingSrc = '';
function switchSource(id) {
  const src = freqSource(id);
  if (!src) return;
  state.freq = id;
  for(const t of state.doc?.tokens||[])if(t.kind==='word')spanOf(t.gi).dataset.band=bandOfToken(t)||'base';
  writeJSON(localStorage, SRC_KEY, id);
  lightKey='';
  state.words.clear();
  state.phrases.clear();
  state.sentences.clear();
  state.recent = [];
  state.auto.clear();
  state.bands = new Set();
  state.focus = null;
  ctxCache.clear();
  syncSeg();
  paint();
  renderRail();
  queueDraftSave();
  tip('词频来源已换成' + src.label + '，已清空选词，重新点选');
}

function requestSource(id) {
  if (!freqSource(id) || id === state.freq) return;


  pendingSrc = id;
  const nameEl = $('src-dlg-name');
  if (nameEl) nameEl.textContent = freqSource(id).label;
  $('src-dlg').showModal();
}

function applyAuto(bands, reason = '档位') {
  state.bands = new Set(bands);
  syncSeg();
  // 只有用户自己加的（不在上一轮 auto 里）才算「手工增删」，切档提示才说得准
  const manual = [...state.words.keys()].filter((k) => !state.auto.has(k)).length;
  state.auto.clear();
  state.words.clear();
  const active = state.bands.size > 0;
  if (active && dict && state.doc) {
    const seen = new Set();
    for (const t of state.doc.tokens) {
      if (t.kind !== 'word' || seen.has(t.base)) continue;
      seen.add(t.base);
      const band = bandOfToken(t);
      // Level 4（来源词表里没有）只在手工点它时才进，默认不圈
      if (!band || !state.bands.has(band)) continue;
      state.words.set(t.base, { base: t.base, pos: t.pos, gis: occurrencesOfBase(t.base), via: null });
      if(practice)preparePracticeWord(state.words.get(t.base));
      state.auto.add(t.base);
    }
  }
  state.recent = state.recent.filter((r) => r.kind !== 'w');
  if (state.words.size) remember('w', [...state.words.keys()][0]);
  // 自动标注换了档，原来那条卡可能已经不在选中里了
  state.focus = null;
  paint(); renderRail(); queueDraftSave();
  if(practice){
    if(!state.words.size && state.bands.size===BAND_ORDER.length){
      for(const word of sampleArticle(true).words){
        const gis=occurrencesOfBase(word.base);
        if(!gis.length)continue;
        const w={base:word.base,pos:word.pos,gis,gi:gis[0]};
        preparePracticeWord(w);
        state.words.set(w.base,w);
      }
      paint();renderRail();
    }
    if(state.words.size<3 && state.bands.size<BAND_ORDER.length){
      $('level-label').textContent='这一档词较少，请划过更多档位';
      return;
    }
    setFrequency(false);
    railScrollEl.scrollTop=0;
    practice.next();practice.suppress();
    return;
  }
  if (!active) return;
  const src = activeSource();
  const label = bandLabel(state.bands);
  const lead = manual ? '切换' + reason + '已重建默认标注 · ' : '';
  if (!state.words.size) {
    tip('这一段没有' + label + '词，换一档或换词频来源，也可以手工点选');
  } else if (state.bands.size === 1) {
    const one = [...state.bands][0];
    const desc = src && src.bandDesc ? src.bandDesc[one] : '';
    tip(lead + BAND_NAME[one] + (desc ? '：' + desc : '') + '，已圈 ' + state.words.size + ' 词');
  } else {
    tip(lead + '已选 ' + label + '，已圈 ' + state.words.size + ' 词');
  }
  queueDraftSave();
}

function tip(text) {
  if (restoring) return;
  notify(text);
}

// ---- 选中范围 -> 词 / 短语 / 整句 ----
// 鼠标与触屏共用同一份原始选区。确认前不改变右栏、高亮或草稿。
const picker = $('phrase-picker');
const pickerWords = $('picker-words');
let picking = null;

function updatePicker() {
  const { words, keep, old } = picking;
  const chosen = selectedPhrase(state.doc, words, keep);
  for (const button of pickerWords.children) {
    button.setAttribute('aria-pressed', String(keep.has(Number(button.dataset.gi))));
  }
  $('picker-count').textContent = '已保留 ' + keep.size + ' / ' + words.length;
  $('picker-preview').textContent = chosen?.text || '请选择要保留的词';
  $('picker-all').disabled = keep.size === words.length;
  $('picker-remove').hidden = !old;
  $('picker-save').disabled = !chosen || (keep.size === 1 && state.doc.tokens[chosen.gis[0]].kind !== 'word');
  $('picker-save').textContent = keep.size === 1 ? '收录单词' : old ? '更新短语' : '收录短语';
}

function revisePicker(keep) {
  picking.touched = true;
  picking.keep = keep;
  $('picker-status').textContent = '手动选择';
  updatePicker();
}

pickerWords.addEventListener('click', e => {
  const button = e.target.closest('button[data-gi]');
  if (!button || !picking) return;
  const gi = Number(button.dataset.gi);
  const keep = picking.keep;
  if (keep.has(gi)) keep.delete(gi);
  else keep.add(gi);
  revisePicker(keep);
});
$('picker-all').onclick = () => revisePicker(new Set(picking.words.map(w => w.gi)));
$('picker-reset').onclick = () => {
  revisePicker(new Set(picking.recommended));
  $('picker-status').textContent = '已恢复推荐';
};
function closePicker() {
  $('picker-save').hidden=$('picker-sentence').hidden=false;
  picking = null;
  picker.close();
}
picker.addEventListener('cancel', () => { picking = null; $('picker-save').hidden=$('picker-sentence').hidden=false; });
$('picker-cancel').onclick = closePicker;
$('picker-sentence').onclick = () => {
  const sent = sentenceAt(picking.words[0].gi);
  closePicker();
  if (state.sentences.has(sent.key)) focusEntry('s', sent.key);
  else toggleSentence(sent);
  if(practice)practice.next();
};
function removePicked(old) {
  const key = phraseKey(old);
  state.phrases.delete(key);
  forget('p', key);
  if (isFocused('p', key)) state.focus = null;
}
function discardPhrase(old) {
  removePicked(old);
  paint(); renderRail(); queueDraftSave();
}
$('picker-remove').onclick = () => {
  const old = picking.old;
  closePicker();
  discardPhrase(old);
};
$('picker-save').onclick = () => {
  const { words, keep, old } = picking;
  if(practice && keep.size!==3){$('picker-status').textContent='请点「全选」，再收录这三个词';return}
  const match = selectedPhrase(state.doc, words, keep);
  if (!match) return;
  closePicker();
  if (old) removePicked(old);
  if (keep.size === 1) {
    const token = state.doc.tokens[match.gis[0]];
    const current = state.words.get(token.base);
    if (!current || current.via || (current.gi ?? current.gis[0]) !== token.gi) {
      toggleWord(token.base, token.gi);
    } else {
      setFocus('w', token.base);
      paint(); renderRail({ kind: 'w', key: token.base, offset: 0 }); queueDraftSave();
    }
    return;
  }
  if(practice)Object.assign(match,practice.phrase);
  collectPhrase(match, old);
  if(practice)practice.next();
};

function collectPhrase(match, old) {
  const key = phraseKey(match);
  preparePhrase(state.doc, match, old && phraseKey(old) === key ? old : match);
  state.phrases.set(key, match);
  remember('p', key);
  setFocus('p', key);
  paint(); renderRail(); railTo('p', key); queueDraftSave();
}

async function suggestGap(session) {
  const { words } = session;
  const first = words[0], last = words.at(-1);
  const text = state.doc.text.slice(first.start, last.end);
  $('picker-status').textContent = '正在推荐，可直接选择';
  let result;
  try {
    const reply = await callAi({ task: 'phrase', text, count: words.length });
    result = reply?.data;
  } catch { /* 未联网时保留完整选区 */ }
  // 弹窗已关闭或用户已经调整过，迟到的推荐不能改变当前结果。
  if (picking !== session) return;
  const match = result && gapPhrase(words, result);
  if (match) {
    session.recommended = match.gis;
    if (!session.touched) {
      session.keep = new Set(match.gis);
      updatePicker();
    }
  }
  if (session.touched) return;
  $('picker-status').textContent = match ? '已推荐保留范围' : '默认完整保留';
}

function routeSelection(gis) {
  mixLight();
  const warning = $('selection-warning');
  if (picker.open || warning.open || !gis.length) return;
  const { kind, words } = classifySelection(state.doc, gis[0], gis.at(-1));
  if (kind === 'crossed') { warning.showModal(); return; }
  if (kind === 'empty') return;
  const first = words[0], last = words.at(-1);
  if (kind === 'sentence') { toggleSentence(sentenceAt(first.gi)); return; }
  if (kind === 'word') {
    if (first.kind === 'word') toggleWord(first.base, first.gi);
    return;
  }
  const old = [...state.phrases.values()].find(p =>
    (p.gap?.from ?? p.gis[0]) === first.gi && (p.gap?.to ?? p.gis.at(-1)) === last.gi);
  if (kind === 'pair') {
    if (old) discardPhrase(old);
    else collectPhrase(selectedPhrase(state.doc, words, new Set([first.gi, last.gi])));
    return;
  }
  const known = recommendPhrase(words);
  const recommended = known?.gis || words.map(w => w.gi);
  picking = { words, old, recommended, keep: new Set(old?.gis || recommended),
    touched: false };
  pickerWords.innerHTML = words.map(w =>
    '<button type="button" data-gi="' + w.gi + '">' + esc(w.text) + '</button>').join('');
  $('picker-status').textContent = old ? '上次选择' : known ? '已推荐保留范围' : '默认完整保留';
  updatePicker();
  picker.showModal();
  pickerWords.scrollTop = 0;
  if (!practice && !known && !old && words.length >= 3 && words.length <= 12 && AI.configured) {
    suggestGap(picking);
  }
}

// 原生选区结束时浏览器可能仍保留 :hover。按下即清除，只有松键移动才重新提示。
// 标点、词间空格和行尾空白都沿用正文标注的排版坐标。
let selectedPositions = [];
const followButton = $('rail-follow');
let following = false, motion = null, frame = 0, previewRow = null;
function stopFollowingMotion() {
  cancelAnimationFrame(frame);
  frame = 0;
  motion = null;
}
function clearPreview() {
  toggleRow(previewRow,false,false);
  previewRow = null;
}
function deselectEntry() {
  openActions=null;
  state.focus = null;
  lightKey = '';
  toggleRow(railScrollEl.querySelector('li[data-kind].on'),false);
  refreshLight();
  queueDraftSave();
}
function setFollowing(on) {
  stopFollowingMotion();
  toggleRow(previewRow,false);
  previewRow=null;
  following = on;
  followButton.setAttribute('aria-pressed', String(on));
  followButton.title = on ? '关闭阅读跟随' : '开启阅读跟随';
  if (on && railMini) setRailMini(false);
  if (on && state.focus) deselectEntry();
}
const mouseAvailable = matchMedia('(any-hover: hover) and (any-pointer: fine)');
followButton.onclick = () => setFollowing(mouseAvailable.matches && !following);
view.listen(mouseAvailable, 'change', e => {
  if (!e.matches && following) setFollowing(false);
});
view.listen(window, 'blur', stopFollowingMotion);
view.listen(window, 'resize', stopFollowingMotion);
view.signal.addEventListener('abort', stopFollowingMotion, {once:true});
for (const event of ['wheel','pointerdown']) {
  railScrollEl.addEventListener(event, stopFollowingMotion, {passive:true});
}
scrollEl.addEventListener('scroll', stopFollowingMotion, {passive:true});

// 临界阻尼的解析解。目标改变时沿用当前位置和速度，避免反复从静止起步。
function advanceReading(now) {
  frame = 0;
  const m = motion;
  if (!m || !view.active || !following || !m.row.isConnected) return stopFollowingMotion();
  const dt = Math.max(0, Math.min(.05, (now - m.time) / 1000));
  m.time = now;
  const rate = 13, decay = Math.exp(-rate * dt);
  const delta = m.y - m.target, slope = m.v + rate * delta;
  m.y = m.target + (delta + slope * dt) * decay;
  m.v = (m.v - rate * slope * dt) * decay;
  const settled = m.reduced || (Math.abs(m.y-m.target)<.6 && Math.abs(m.v)<8);
  if (!settled) {
    railScrollEl.scrollTop = m.y;
    frame = requestAnimationFrame(advanceReading);
    return;
  }
  railScrollEl.scrollTop = m.target;
  m.y = m.target;
  m.v = 0;
  if (m.hit == null) return;
  if (now - m.since < 350) {
    frame = requestAnimationFrame(advanceReading);
    return;
  }
  // 仅展示已有详情，不触发反向原文定位、AI 调用或手动选中。
  previewRow = m.row;
  toggleRow(previewRow,true);
}
function trackWord(base, hit) {
  const now = performance.now();
  if (motion?.base === base) {
    if (motion.hit === hit) return;
    motion.hit = hit;
    motion.since = now;
  } else {
    const row = $('words').querySelector('li[data-key="' + CSS.escape(base) + '"]');
    if (!row) return;
    const top = () => row.getBoundingClientRect().top - railScrollEl.getBoundingClientRect().top - railHead();
    const distance = top();
    if (previewRow && previewRow !== row) clearPreview();
    const target = Math.max(0, railScrollEl.scrollTop + top());
    const y = Math.max(0, target - distance);
    railScrollEl.style.setProperty('--word-top', Math.ceil(Math.max(y,target))+'px');
    railScrollEl.scrollTop = y;
    motion = {base, row, hit, since:now, time:now, target, y, v:motion?.v || 0,
      reduced:matchMedia('(prefers-reduced-motion: reduce)').matches};
  }
  if (!frame) frame = requestAnimationFrame(advanceReading);
}
function positionAtPointer(e) {
  const token = e.target.closest('[data-gi]');
  if (token) return Number(token.dataset.gi);
  const gap = e.target.closest('[data-after]');
  if (gap) return Number(gap.dataset.after);
  if (!geometry || !readingLines.length) return null;
  const origin = $('hl').getBoundingClientRect();
  const y = e.clientY - origin.top, x = e.clientX - origin.left;
  let lo = 0, hi = readingLines.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (readingLines[mid].bottom < y) lo = mid + 1;
    else hi = mid;
  }
  const line = readingLines[lo];
  if (!line) return Infinity;
  if (y < line.top) return -1;
  const item = line.items.find(part => part.right >= x);
  if (!item) return line.items.at(-1).gi;
  return x < item.left ? item.gi - 1 : item.gi;
}
function followReading(e) {
  if (!following || !selectedPositions.length || !view.active || e.target.closest('button')) return;
  const gi = positionAtPointer(e);
  if (gi == null) return;
  // 同一词每次出现都参与定位，联想词没有原文位置则不参与。
  let lo = 0, hi = selectedPositions.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (selectedPositions[mid] <= gi) lo = mid + 1;
    else hi = mid;
  }
  const base = state.doc.tokens[selectedPositions[Math.max(0, lo-1)]].base;
  trackWord(base, e.target.closest('.tk[data-base]') && selectedPositions[lo-1] === gi ? gi : null);
}
docEl.addEventListener('pointermove', e => {
  if (!e.buttons && e.pointerType === 'mouse') followReading(e);
}, {passive:true});
for (const event of ['pointerdown','pointerleave','pointercancel','pointerup']) {
  docEl.addEventListener(event, stopFollowingMotion);
}
let hoveredToken = null;
function clearTokenHover() {
  hoveredToken?.classList.remove('mouse-hover');
  hoveredToken = null;
}
docEl.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' || e.buttons) return;
  const token = e.target.closest('.tk');
  if (token === hoveredToken) return;
  clearTokenHover();
  hoveredToken = token;
  token?.classList.add('mouse-hover');
});
docEl.addEventListener('pointerdown', clearTokenHover);
docEl.addEventListener('pointerleave', clearTokenHover);
docEl.addEventListener('pointercancel', clearTokenHover);
view.listen(window,'blur', clearTokenHover);

// 拖选后浏览器还会补一个 click，用这个标记把它吃掉，避免同一次拖选又被当成单击
let suppressClick = false;

// 监听挂在 document 上：从正文里往外拖时，mouseup 的落点常常已经不在 #doc 里
// （句号右侧、正文下方的空白），挂在 docEl 上根本收不到事件。起点是否在正文里由下面的 anchor 判断。
view.listen(document,'mouseup', () => {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return;
  const range = sel.getRangeAt(0);
  // 只看「按下点」在不在正文里：从最后一句往外拖（越过句号、拖出纸面）时 commonAncestor 会跑到
  // body/#stage，用旧的 contains 判断会整段丢掉；改成用 anchor 判断起点，选区伸到纸外也照收。
  const anchor = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
  if (!anchor || !docEl.contains(anchor)) return;
  const gis = [];
  for (const el of docEl.querySelectorAll('.tk')) {
    // 只计入实际选到的字符。终点刚好停在下一个词的偏移 0 时，不能算跨句。
    const text = el.firstChild;
    if (!text || !range.intersectsNode(text)) continue;
    const start = range.startContainer === text ? range.startOffset : 0;
    const end = range.endContainer === text ? range.endOffset : text.length;
    if (start < end) gis.push(Number(el.dataset.gi));
  }
  sel.removeAllRanges();
  if (!gis.length) return;
  suppressClick = true;
  setTimeout(() => { suppressClick = false; }, 0);
  if(practice)practice.drag(gis);else routeSelection(gis);
});

docEl.addEventListener('click', (e) => {
  if (suppressClick) return;
  const el = e.target.closest('.tk');
  if (!el || el.classList.contains('plain')) return;
  const sel = window.getSelection();
  if (sel && !sel.isCollapsed) return;
  toggleWord(el.dataset.base, Number(el.dataset.gi), null, null, true);
});

// 手机上系统会把长按/拖动当成选字，弹出手柄而拿不到我们的 range。
// 这里关掉系统选字（见 CSS），自己用 pointer 事件把手指划过的 token 收成一段。
let touchDrag = null;

function clearTouchPick() {
  for (const el of docEl.querySelectorAll('.tk.touch-pick')) el.classList.remove('touch-pick');
}

function activateTouchDrag() {
  if (!touchDrag) return;
  touchDrag.active = true;
  docEl.classList.add('touch-dragging');
  // 长按进入选择后先锁住纸面滚动，跨行拖选时页面才不会跟着手指走
  scrollEl.style.overflowY = 'hidden';
}

function releaseTouchDrag() {
  docEl.classList.remove('touch-dragging');
  scrollEl.style.overflowY = '';
}

function markTouchRange(from, to) {
  const a = Math.min(from, to);
  const b = Math.max(from, to);
  const gis = [];
  for (let i = a; i <= b; i++) {
    const el = spanOf(i);
    if (!el) continue;
    gis.push(i);
    el.classList.add('touch-pick');
  }
  return gis;
}

function endTouchDrag(e) {
  if (!touchDrag) return;
  if (e && e.pointerId != null && e.pointerId !== touchDrag.id) return;
  const drag = touchDrag;
  touchDrag = null;
  clearTimeout(drag.timer);
  releaseTouchDrag();
  clearTouchPick();
  if (!drag.active) return;
  const gis = drag.last && drag.last.length ? drag.last : [drag.from];
  suppressClick = true;
  setTimeout(() => { suppressClick = false; }, 0);
  if(practice)practice.drag(gis);else routeSelection(gis);
}

docEl.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' || (e.button != null && e.button > 0)) return;
  const el = e.target.closest('.tk');
  if (!el) return;
  touchDrag = {
    id: e.pointerId,
    from: Number(el.dataset.gi),
    x: e.clientX,
    y: e.clientY,
    active: false,
    last: null,
    timer: 0,
  };
  touchDrag.timer = setTimeout(() => {
    if (!touchDrag) return;
    activateTouchDrag();
    touchDrag.last = markTouchRange(touchDrag.from, touchDrag.from);
  }, 320);
}, { passive: true });

docEl.addEventListener('pointermove', (e) => {
  if (!touchDrag || e.pointerId !== touchDrag.id) return;
  const dx = e.clientX - touchDrag.x;
  const dy = e.clientY - touchDrag.y;
  if (!touchDrag.active) {
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
    clearTimeout(touchDrag.timer);
    // 明显的纵向手势留给页面滚动；横向拖动或长按后拖动才进入选择
    if (Math.abs(dx) <= Math.abs(dy) * 1.15) { touchDrag = null; return; }
    activateTouchDrag();
  }
  // 不要在这里 preventDefault：触屏上取消 pointermove 的默认行为会让后续 pointermove 停发，
  // 手势能不能滚由 CSS 的 touch-action 决定。
  const hit = document.elementFromPoint(e.clientX, e.clientY);
  const tk = hit && hit.closest('.tk');
  if (!tk || !docEl.contains(tk)) return;
  clearTouchPick();
  touchDrag.last = markTouchRange(touchDrag.from, Number(tk.dataset.gi));
}, { passive: false });

docEl.addEventListener('pointerup', endTouchDrag);
docEl.addEventListener('pointercancel', (e) => {
  if (!touchDrag || e.pointerId !== touchDrag.id) return;
  clearTimeout(touchDrag.timer);
  touchDrag = null;
  releaseTouchDrag();
  clearTouchPick();
});
docEl.addEventListener('contextmenu', (e) => {
  if (touchDrag) e.preventDefault();
});

view.listen(document,'keydown', (e) => {
  if (e.key === 'Escape') {
    const sel = window.getSelection();
    if (sel) sel.removeAllRanges();
  }
});

$('words').addEventListener('click', onRailClick);
$('phrases').addEventListener('click', onRailClick);
$('sentences').addEventListener('click', onRailClick);

// 短语 / 句子按 key 找回原对象：反馈按钮只带 kind+key，重做时要用原句当语境
function sentenceOf(key) {
  for (const s of state.sentences.values()) if (s.key === key) return s;
  return null;
}
// 赞：只在本机记一笔，不发请求。踩：把这条打回重做（更强的推理、不吃旧缓存）。
// 重做：清掉这一条的旧结果，带 retry 重新问（更强推理、不吃缓存）
async function handleRedo(kind,key){
  const w=entryFor(kind,key);
  if(!w||w.redoing || (kind==='p'&&phrasePending(w)) ||
    (kind==='s'&&(AI.pendingS.has(key)||AI.pendingT.has(key))))return tip('正在处理，请稍候');
  const previous=snapshotEntry(kind,w),id=useKey(kind,w),oldHistory=w.versions?.[id];
  w.redoing=true;renderRail();
  try{
    let next;
    if(kind==='s'){
      tip('正在重新生成语法和译文…');
      const [analysis,translation]=await Promise.allSettled([
        callAi({task:'grammar',sentence:w.text,retry:'bad'}),
        callAi({task:'translate',sentences:[w.text],retry:'bad'})
      ]);
      if(entryFor(kind,key)!==w)return;
      const zh=translation.value?.items?.[0]?.zh?.trim();
      const g=normalizeGrammar(analysis.value?.data,w.text);
      const valid=g.clauses.length || g.points.length || Object.values(g.main).some(Boolean) || g.note;
      const reason=r=>String(r.reason?.message || '未返回有效内容').slice(0,90);
      if(!zh && !valid)throw Error('语法：'+reason(analysis)+'，译文：'+reason(translation));
      next={zh:zh||previous.zh,grammar:valid?g:previous.grammar,source:'ai'};
      if(view.active){
        if(!zh)tip('语法已更新，译文未更新：'+reason(translation));
        else if(!valid)tip('译文已更新，语法未更新：'+reason(analysis));
        else tip('语法和译文已重新生成');
      }
    }else{
      const ctx=kind==='p'?w.ctx:contextOf(key);
      const result=await callAi({task:'gloss',items:[{w:kind==='p'?w.text:key,ctx,phrase:kind==='p'}],retry:'bad'});
      const entry=result.items?.find(x=>x.w?.toLowerCase()===(kind==='p'?w.text:key).toLowerCase());
      if(!entry?.zh)throw Error('未返回对应释义');
      const pos=normalizePos(entry.pos)||previous.pos;
      next=kind==='p'?{zh:entry.zh,source:'ai'}:{pos,abbr:posZh(pos),items:entry.zh.split(/[；;]/).map(x=>x.trim()).filter(Boolean),source:'ai'};
    }
    if(entryFor(kind,key)!==w||id!==useKey(kind,w)||oldHistory!==w.versions?.[id])return;
    recordVersion(kind,w,previous,next,'ai');
    aiSave();
  }catch(err){if(view.active && entryFor(kind,key)===w)tip('重做未完成，保留原版本。'+err.message)}
  finally{w.redoing=false;if(view.active && entryFor(kind,key)===w){renderRail();saveDraftNow()}}
}

let revealTimer;
view.signal.addEventListener('abort',()=>clearTimeout(revealTimer),{once:true});
function onRailClick(e) {
  const version=e.target.closest('[data-step]');
  if(version){stepVersion(version.dataset.kind,version.dataset.key,Number(version.dataset.step));return}
  const unresolved = e.target.closest('.sense-pending,.pos-choice');
  if (unresolved) {
    const w = state.words.get(unresolved.closest('li.word').dataset.key);
    if (w) resolveMissing([w],false);
    return;
  }
  const redo = e.target.closest('.redo');
  if (redo) {
    e.stopPropagation();
    sentenceJob(handleRedo(redo.dataset.kind, redo.dataset.key));
    return;
  }
  const x = e.target.closest('.x');
  if (x) {
    e.stopPropagation();
    const bag = x.dataset.kind === 'w' ? state.words : x.dataset.kind === 'p' ? state.phrases : state.sentences;
    if(x.dataset.kind==='w')AI.forced.delete(x.dataset.key);
    const victim=x.closest('li[data-kind]');
    const shift=touchList() && !quietRows.matches && victim ? victim.getBoundingClientRect().height:0;
    const siblings=new Map();
    for(let n=shift && victim.nextElementSibling;n && siblings.size<24;n=n.nextElementSibling)
      siblings.set(n.dataset.key,n.getBoundingClientRect().top);
    bag.delete(x.dataset.key);
    if(x.dataset.kind==='s'){AI.pendingS.delete(x.dataset.key);AI.pendingT.delete(x.dataset.key)}
    forget(x.dataset.kind, x.dataset.key);
    if (isFocused(x.dataset.kind, x.dataset.key)) state.focus = null;
    paint(); renderRail();
    if(shift)for(const el of railScrollEl.querySelectorAll('li[data-kind]')){
      if(el.dataset.kind===x.dataset.kind && siblings.has(el.dataset.key))
        el.animate([{translate:'0 '+(siblings.get(el.dataset.key)-el.getBoundingClientRect().top)+'px'},{translate:'0 0'}],{duration:300,easing:'cubic-bezier(.2,.8,.25,1)'});
    }
    queueDraftSave();
    return;
  }
  if(e.target.closest('.acts'))return;
  const rw = e.target.closest('.rw');
  if (rw) {
    e.stopPropagation();
    const owner = rw.closest('li.word');
    toggleWord(rw.dataset.rel, null, owner ? owner.dataset.key : null, rw.dataset.g, true);
    return;
  }
  const li = e.target.closest('li[data-kind]');
  if (li) {
    const same = isFocused(li.dataset.kind, li.dataset.key) || previewRow === li;
    if (following) setFollowing(false);
    const mobile=touchList() && li.dataset.kind!=='s';
    if (same && !railMini && (!mobile || li.hasAttribute('data-actions'))) deselectEntry();
    else {
      openActions=mobile?{kind:li.dataset.kind,key:li.dataset.key}:null;
      focusEntry(li.dataset.kind, li.dataset.key, li);
      if(mobile){
        const top=railScrollEl.scrollTop;
        clearTimeout(revealTimer);
        revealTimer=setTimeout(()=>{
          if(!view.active || !li.isConnected || !li.hasAttribute('data-actions') || Math.abs(railScrollEl.scrollTop-top)>1)return;
          const rect=li.getBoundingClientRect(), box=railScrollEl.getBoundingClientRect();
          const bottom=document.documentElement.dataset.tools==='bottom'
            ? Math.min(box.bottom,document.getElementById('pagenav').getBoundingClientRect().top-6):box.bottom;
          const dy=Math.min(rect.bottom-bottom,rect.top-box.top-railHead());
          if(dy>1)railScrollEl.scrollBy({top:dy,behavior:quietRows.matches?'instant':'smooth'});
        },quietRows.matches?0:380);
      }
    }
    queueDraftSave();
  }
}

// ---- 档位条：按住拖动选区间，松手才应用（拖的过程只改预览） ----
(() => {
  const hit = $('level-hit');
  if (!hit) return;
  let drag = null;
  const zoneAt = (clientX) => {
    const r = hit.getBoundingClientRect();
    const t = Math.max(0, Math.min(0.9999, (clientX - r.left - 14) / Math.max(1, r.width - 28)));
    return Math.min(4, Math.floor(t * 5));
  };
  hit.addEventListener('pointerdown', (e) => {
    if (!frequency.open)return;
    const z = zoneAt(e.clientX);
    drag = { a: z, b: z, x0: e.clientX, moved: false };
    try { hit.setPointerCapture(e.pointerId); } catch { /* 老浏览器没有 */ }

    drawRange(z,z);
    e.preventDefault();
  });
  hit.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (Math.abs(e.clientX - drag.x0) > 3) drag.moved = true;
    drag.b = zoneAt(e.clientX);
    drawRange(Math.min(drag.a, drag.b), Math.max(drag.a, drag.b));
  });
  const end = () => {
    if (!drag) return;
    const a = drag.a, b = drag.b, moved = drag.moved;
    drag = null;

    const lo = Math.min(a, b), hi = Math.max(a, b);
    const same = state.bands.size === 1 && state.bands.has(BAND_ORDER[lo]);
    if (!moved && lo === hi && same) clearBands(); // 点同一个单档再点一次＝关掉
    else applyAuto(new Set(BAND_ORDER.slice(lo, hi + 1)));
  };
  hit.addEventListener('pointerup', end);
  hit.addEventListener('pointercancel',()=>{drag=null;syncSeg()});
})();

function clearBands(){
  if(confirm('清空当前词频档位和全部已选单词？短语和句子会保留。'))applyAuto(new Set());
  else syncSeg();
}
$('level-clear').onclick=clearBands;
// 换来源：注册表里有几个就按顺序循环（当前两个：高考 ↔ 通用）；有选词时先弹确认
$('level-src').addEventListener('click', (e) => {
  e.stopPropagation();
  const list = freqSourceList();
  if (list.length < 2) return;
  const i = list.findIndex((s) => s.id === state.freq);
  const next = list[(i + 1) % list.length];
  if (next) requestSource(next.id);
});

$('src-dlg-ok').addEventListener('click', () => {
  $('src-dlg').close();
  const id = pendingSrc;
  pendingSrc = '';
  if (id) switchSource(id);
});
$('src-dlg').addEventListener('close', () => { pendingSrc = ''; });

// 右栏右上角：换排版时保留首个可见条目。
const miniBtn = $('rail-mini');
if(miniBtn)miniBtn.addEventListener('click',e=>{
  e.stopPropagation();
  const anchor=railAnchor();
  if (following) setFollowing(false);
  setRailMini(!railMini);
  if(anchor)railTo(anchor.kind,anchor.key,'instant');

  queueDraftSave();
});

// 清单数据：屏幕选完就落成一份纯数据，排版页只认这份数据，不认选词台的 DOM
function buildSheet() {
  const words = [...state.words.values()].sort(byFirstAppear).map((w) => {
    const s = senseOf(w);
    const knowledge=knowledgeFor(w,s);
    const all=knowledge.map(v=>v.definition);
    return {
      base: w.base,
      pos: normalizePos(s.pos)||normalizePos(s.abbr)||w.pos||'',
      occurrenceSenses:w.gis.length>1 && w.occurrenceSenses && Object.keys(w.occurrenceSenses).length ? w.occurrenceSenses : undefined,
      abbr: s.abbr,
      // 考查编辑器使用当前的词频档
      band: paperBand(w.base),
      items: all, knowledge, curated:w.curated, occurrenceIds:w.gis, versions:w.versions, removed:w.removed,
      on: s.source && w.restoredOn?.length === all.length ? w.restoredOn : all.map((_, i) => knowledge[i].isContextual || i < 2),
      gi: w.gi ?? w.gis[0],
      contextSource: s.source,
      contextPending: Boolean(w.gis.length && !s.source),
      ai: s.ai,
      // PDF 只分两级：第 2 层及以下一律压成第 2 层
      // 默写默认问法：高频/初中词「给中文写英文」，其余「给英文写中文」（见 dict.examDir）。
      // 选词台不再给切换入口，要改就在考查编辑器里按词改
      dir: dict ? dict.examDir(w.base) : 'e2c',
      // 考试标签一起带走：纸面或后续导出要显示「高考 / 六级 / 专八」时不用再查词库
      tags: dict ? dict.tagsOf(w.base) : [],
      // 真题频次也带走：纸面暂时不印，留着给「真题 N 次」那一行和导出用
      freq: freqOf(w.base),
      depth: depthOfWord(w.base) > 0 ? 1 : 0,
      via: w.via && state.words.has(w.via.from) ? { rel: w.via.rel, from: w.via.from } : null,
    };
  });
  const phrases = [...state.phrases.values()].map(p=>({...phraseSnapshot(p),versions:p.versions}));
  const sentences = [...state.sentences.values()].map((s) => ({
    text: s.text, contextSource:s.source,versions:s.versions, sentenceKey:s.key,
    zh: AI.tr.get(s.key) || '',
    grammar: AI.grammar.get(s.key) || null,
  }));
  const saved=state.savedExam;
  const retain=saved && [[words,'words','base'],[phrases,'phrases','text'],[sentences,'sentences','text']].every(([items,k,prop])=>
    items.length===saved[k]?.length && items.every((row,i)=>row[prop]===saved[k][i][prop]));
  if(retain)for(const [items,k] of [[words,'words'],[phrases,'phrases'],[sentences,'sentences']])
    items.forEach((row,i)=>{row.uid=saved[k][i].uid});
  return {
    ...(retain?{marks:saved.marks,dir:saved.dir}:{}),
    v: 1,
    createdAt: state.createdAt ||= new Date().toISOString(),
    usageId,
    mergedExam: true,
    printTitle: state.printTitle, note: state.note, custom:state.custom,
    historyId: draftHistId,
    source: state.doc ? state.doc.text : '', sourceStyles:state.sourceStyles,
    freq: state.freq,
    words, phrases, sentences,
  };
}

// ---- 会话草稿 ----
// 选词台的状态只在这一个页面里活着；去考查/清单再退回来时，用这份草稿原样还原。
// 存进 sessionStorage：关掉标签页就没了，不会把「上一页」带到下一次开新文章。
let restoring = false;   // 还原过程中不写草稿、不弹提示
let draftTimer = 0;

function snapshotDraft() {
  if (!state.doc) return null;
  return {
    mini:railMini,
    scroll:scrollEl.scrollTop,
    railScroll:railScrollEl.scrollTop,
    focus:state.focus,
    text: state.doc.text,
    bands: [...state.bands],
    freq: state.freq,
    auto: [...state.auto],
    payload: buildSheet(),
  };
}

function saveDraftNow() {
  if(practice)return;
  if (restoring || !view.active || view.loading) return;
  const snap = snapshotDraft();
  if (snap) saveSelectDraft(snap);
}

function queueDraftSave() {
  if(practice)return;
  if (restoring) return;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(saveDraftNow, 400);
}

// 关页面/切到别的页时补存一次，防抖那 400ms 不至于把最后一次点选丢掉
view.listen(window,'pagehide', saveDraftNow);

// 还原顺序：先分词 → 再摆回档位开关 → 最后用草稿里的清单重建选中集。
// 注意别走 applyAuto：那会按档位把词重新圈一遍，用户离开前特意取消的词又冒出来。
function restoreDraft(draft) {
  if(freqSource(draft.freq))state.freq=draft.freq;
  boot(draft.text,draft.payload?.usageId,true,draft.payload?.sourceStyles);
  draftHistId = draft.payload?.historyId || '';
  historyDrawer.setCurrent(draftHistId);
  state.bands = new Set(Array.isArray(draft.bands) ? draft.bands : []);
  if (freqSource(draft.freq)) state.freq = draft.freq;
  syncSeg();
  state.focus=draft.focus||null;
  applyPayload(draft.payload, { announce: false, skipBoot: true });
  // auto 集合决定切档时「哪些算手工增删」，跟着一起回来
  state.auto = new Set(Array.isArray(draft.auto) ? draft.auto : []);
  if(draft.mini)setRailMini(true);
  scrollEl.scrollTop=draft.scroll||0;
  railScrollEl.scrollTop=draft.railScroll||0;
}

// 只让真正按原句确认过的义项进入考查。离线或模型缺答时允许就地确认。
function resolveMissing(words,continueAfter) {
  const dialog = document.createElement('dialog');
  dialog.className = 'sense-dialog';
  const current = review;
  dialog.innerHTML = '<div class="dlg-in"><h3>确认语境义 · '+words.length+' 词</h3>'+
    '<p class="dlg-note">点击符合原句的义项，或直接填写。'+
    (current.error ? esc(current.error.slice(0,80))+'。' : '')+
    (reviewOnline ? '也可以重试未完成的词。' : '自动复核需登录云端或配置 <a href="/public/ai.html" target="_blank" rel="noopener">AI 服务</a>。')+
    '</p><div class="sense-list"></div><div class="dlg-row"><button type="button" data-close>返回</button>'+
    '<button type="button" data-retry>重新复核</button><button type="button" class="primary" data-accept>'+
    (continueAfter ? '确认并继续' : '确认')+'</button></div></div>';
  const entries = words.map(w=>{
    const row = current.rowFor(w);
    const line = document.createElement('div');
    const candidates = row?.candidates || (dict?.senseLines(w.base)||[]).flatMap(l=>l.items.map(text=>({...l,text})));
    const item = senseOf(w);
    const block = {w,line,item};
    line.innerHTML = '<b>'+esc(w.base)+'</b><p>'+esc(row?.fullContext || row?.context || '本文未出现该词，请按所需含义填写。')+'</p>'+
      '<div class="sense-options">'+candidates.map(c=>'<button type="button">'+esc(c.abbr+' '+c.text)+'</button>').join('')+'</div>'+
      '<input maxlength="12" aria-label="词性" placeholder="词性"><input maxlength="40" aria-label="'+esc(w.base)+' 的语境义" placeholder="填写语境义">';
    const [pos,input] = line.querySelectorAll('input');
    pos.value = item.abbr || posZh(item.pos);
    if(!continueAfter && item.source)input.value=item.items[0]||'';
    const choices=document.createElement('select');
    choices.setAttribute('aria-label','选择词性');
    choices.innerHTML='<option value="">选择词性</option>'+Object.entries(POS_ABBR_UI)
      .filter(([k,label])=>label && k!=='np').map(([k,label])=>'<option value="'+k+'">'+label+'</option>').join('');
    choices.value=normalizePos(pos.value);
    pos.addEventListener('input',()=>{choices.value=normalizePos(pos.value)});
    choices.onchange=()=>{
      if(!choices.value)return;
      const hit=candidates.find(c=>c.pos===choices.value);
      pos.value=hit?.abbr || posZh(choices.value);
      if(hit)input.value=hit.text;
      input.focus();
    };
    line.querySelector('.sense-options').before(choices);
    line.querySelectorAll('button').forEach((button,i)=>button.onclick=()=>{
      input.value = candidates[i].text;
      pos.value = candidates[i].abbr;
      choices.value=candidates[i].pos;
      input.focus();
    });
    dialog.querySelector('.sense-list').append(line);
    return {...block,pos,input,candidates};
  });
  const finish = async retry=>{
    if (review!==current) { dialog.close(); return; }
    const missing = entries.find(e=>!e.input.value.trim() && !senseOf(e.w).source);
    if (missing && !retry) { missing.input.focus(); notify('请为 '+missing.w.base+' 选择或填写语境义。'); return; }
    for (const {w,pos,input,candidates,item} of entries) {
      const text = input.value.trim();
      if (!text) continue;
      const abbr = pos.value.trim();
      const choice = candidates.find(c=>c.text===text && c.abbr===abbr);
      const tag = normalizePos(abbr) || item.pos;
      const items=tag===item.pos ? item.items : candidates.find(c=>c.pos===tag)?.items || [];
      const next=promote(choice || {text,abbr:abbr||posZh(tag),pos:tag,items},'manual');
      recordVersion('w',w,snapshotEntry('w',w),next,'manual');
      w.pos=w.contextSense.pos;
      delete w.restoredOn;
      AI.forced.delete(w.base);
    }
    dialog.close();
    if(!continueAfter && words.length===1 && !retry){
      lightKey=words[0].base;
      state.focus={kind:'w',key:lightKey};
    }
    renderRail();
    saveDraftNow();
    if (retry) await aiStatus();
    if (review!==current) return;
    if (retry) await current.flush(true);
    if(continueAfter && review===current)enterExam();
  };
  dialog.querySelector('[data-close]').onclick=()=>dialog.close();
  dialog.querySelector('[data-retry]').onclick=()=>finish(true);
  dialog.querySelector('[data-accept]').onclick=()=>finish(false);
  dialog.onclose=()=>dialog.remove();
  dismissNotice();
  document.body.append(dialog);
  dialog.showModal();
}

let entering=false;
// A saved exam can override meanings without replacing the selection draft.
function withExamWords(sheet){
  if(!sheet.historyId)return sheet;
  const saved=getHistory(sheet.historyId)?.payload;
  if(!saved||saved.source!==sheet.source)return sheet;
  const overrides=new Map(saved.words?.filter(w=>w.selectionWord).map(w=>[w.selectionWord.base,w]));
  if(!overrides.size)return sheet;
  const words=sheet.words.map(w=>{
    const edited=overrides.get(w.base);
    if(!edited)return w;
    return {...edited,uid:w.uid,selectionWord:w};
  });
  return {...sheet,words};
}
async function enterExam(){
  if(entering||!view.active)return;
  if(!hasSomethingToKeep()){tip('请先选择要考查的内容');return}
  entering=true;
  try {
  const pending=review?.flush();
  await Promise.allSettled([pending,...sentenceJobs,...[...state.phrases.values()].filter(phrasePending).map(p=>resolvePhrases([p],callAi))]);
  if(!view.active)return;
  const snapshot=snapshotDraft();
  saveSelectDraft(snapshot);
  const sheet=withExamWords(snapshot.payload);
  try {
    const old=readJSON(sessionStorage,'exam-v1');
    if(!old || old.usageId!==sheet.usageId || (old.historyId||'')!==(sheet.historyId||'') ||
       old.selection!==selectionKey(sheet)){
      sessionStorage.setItem('sheet-v1', JSON.stringify(sheet));
      const restored=getHistory(sheet.historyId)?.payload?.examDraft;
      if(restored && restored.usageId===sheet.usageId && restored.source===sheet.source &&
         restored.selection===selectionKey(sheet)) {
        sessionStorage.setItem('exam-v1',JSON.stringify({...restored,historyId:sheet.historyId,sourceStyles:sheet.sourceStyles,printTitle:sheet.printTitle}));
      } else sessionStorage.removeItem('exam-v1');
    }
  } catch {
    tip('浏览器存不下这份清单，先少选一些');
    return;
  }
  prepareExam(sheet.usageId);
  await view.go('/public/exam.html');
  }finally{entering=false}
}

function resetFix() {
  fix.usageId = newUsageId();
  fix.busy = false;
  fix.original = '';
  fix.result = '';
  fix.changes = [];
  fix.skip = false;
  $('fix-undo').hidden = true;
}

function setFixState(text, isErr) {
  notify(text, isErr ? 5000 : 3200);
}

async function correctText(text) {
  if (!text) { setFixState('先粘贴一段文本', true); return null; }
  if (fix.busy) return null;
  if (AI.configured === null) await aiStatus();
  if (!AI.configured) {
    setFixState('还没配置 AI：去「AI 服务」填一个自己的 Key', true);
    return null;
  }
  fix.busy = true;
  $('src').contentEditable='false';
  $('edit-cancel').disabled=true;
  $('fix').disabled = true;
  $('ok').disabled = true;
  setFixState('正在纠错…');
  try {
    const r = await callAi({ task: 'correct', text }, fix.usageId);
    const data = r && r.data;
    if (!data || typeof data.text !== 'string' || !data.text.trim()) throw new Error('模型没有返回可用的文本');
    const before = text;
    const after = data.text.trim();

    const styles=editor.read().styles;
    const lines=after.split(/\n+/).filter(x=>x.trim());
    if(lines.length!==styles.length)throw new Error('纠错改变了分段，已保留原文');
    fix.original=before;
    fix.changes=Array.isArray(data.changes)?data.changes:[];
    const parts=before.split(/(\n+)/);
    let i=0;
    fix.result=parts.map(part=>part.trim()?lines[i++].trim():part).join('');
    editor.write(fix.result,styles);
    $('fix-undo').hidden = after === before;
    setFixState(after === before ? '没发现明显错误' : '已修正 ' + fix.changes.length + ' 处，可撤销');
    return fix.result;
  } catch (err) {
    setFixState(String(err && err.message || err).slice(0, 120), true);
    return null;
  } finally {
    fix.busy = false;
    $('src').contentEditable='true';
    $('edit-cancel').disabled=false;
    $('fix').disabled = false;
    $('ok').disabled = false;
  }
}

// Keep a single toolbar with its original handlers and the editor selection.
const editBar=$('edit-bar');
editBar.hidden=true;
railEl.append(editBar);
const editor=mountSourceEditor($('src'),editBar);
const editPanel = $('source-editor');
let editMode = '', originalRows, blankRequested = false;
function setEditorTools(active){
  editBar.hidden=!active;
  railBar.inert=railScrollEl.inert=active;
  $('stage').toggleAttribute('data-editing',active);
  if(view.active)window.dispatchEvent(new Event('folio-editor'));
  if(active)editBar.scrollLeft=editBar.scrollTop=0;
  fitEditor();
}
let fitFrame=0, caretFrame=0;
function revealEditorCaret(){
  caretFrame=0;
  const src=$('src'), selection=window.getSelection();
  if(!editMode || !view.active || !selection?.isCollapsed || !selection.rangeCount ||
      !src.contains(selection.anchorNode))return;
  const line=selection.getRangeAt(0).getBoundingClientRect();
  if(!line.height)return;
  const bounds=src.getBoundingClientRect();
  const gap=Math.min(bounds.height*.2, line.height*1.5);
  if(line.bottom>bounds.bottom-gap)src.scrollTop+=line.bottom-bounds.bottom+gap;
  else if(line.top<bounds.top+4)src.scrollTop+=line.top-bounds.top-4;
}
function queueCaret(){
  if(!caretFrame)caretFrame=requestAnimationFrame(revealEditorCaret);
}
function fitEditor(){
  cancelAnimationFrame(fitFrame);
  fitFrame=0;
  const viewport=window.visualViewport, stage=$('stage');
  // Keep zoom gestures available. A pinched viewport is not a keyboard.
  const keyboard=editMode && view.active && viewport && Math.abs(viewport.scale-1)<.02
    && innerHeight-viewport.height>90;
  if(keyboard){
    stage.style.setProperty('--editor-height',viewport.height+'px');
    stage.style.setProperty('--editor-top',viewport.offsetTop+'px');
    stage.toggleAttribute('data-keyboard',true);
    queueCaret();
  }else if(stage.hasAttribute('data-keyboard')){
    stage.removeAttribute('data-keyboard');
    stage.style.removeProperty('--editor-height');
    stage.style.removeProperty('--editor-top');
  }
}
function queueEditorFit(){
  if(editMode && view.active && !fitFrame)fitFrame=requestAnimationFrame(fitEditor);
}
if(window.visualViewport)for(const event of ['resize','scroll']){
  view.listen(visualViewport,event,queueEditorFit,{passive:true});
}
view.listen(window,'resize',queueEditorFit,{passive:true});
view.listen($('src'),'input',()=>{if($('stage').hasAttribute('data-keyboard'))queueCaret()});
view.signal.addEventListener('abort',()=>{
  cancelAnimationFrame(fitFrame);
  cancelAnimationFrame(caretFrame);
},{once:true});
let portraitHintShown=false;
function beginEdit(mode, blank) {
  if (following) setFollowing(false);
  resetFix();
  dismissNotice();
  editMode = mode;
  editPanel.hidden = false;
  scrollEl.hidden = true;
  setEditorTools(true);
  $('level-face').disabled=true;
  editor.write(blank ? '' : state.doc?.text || '', blank ? [] : state.sourceStyles);
  originalRows = editor.read();
  $('src').scrollTop=0;
  $('src').focus({preventScroll:true});
  if(!portraitHintShown && navigator.maxTouchPoints && innerWidth>innerHeight && innerHeight<600){
    portraitHintShown=true;
    notify('竖屏输入可看到更多正文'+(AI.configured?' · 分析前将自动纠错':''),3200);
  }else if (AI.configured) setFixState('分析前将自动纠错');
}
function openTextEditor(blank=false) {
  if(editMode){$('src').focus();return}
  if(entering || $('edit-choice').open)return;
  const example = [greetingText,storyText].includes(state.doc?.text);
  if(!example && (state.doc?.text || state.custom?.length)) {
    blankRequested=blank;
    $('edit-choice').returnValue='cancel';
    $('edit-choice').showModal();
  } else beginEdit('new',true);
}
$('edit-choice').addEventListener('close',()=>{
  const mode=$('edit-choice').returnValue;
  if(mode==='keep'||mode==='replace')beginEdit(mode,blankRequested);
});
function endEdit() {
  editMode='';
  editPanel.hidden=true;
  scrollEl.hidden=false;
  setEditorTools(false);
  $('level-face').disabled=false;
  scheduleRepaint();
}
$('edit-cancel').onclick=()=>{if(!fix.busy)endEdit()};
$('swap').addEventListener('click', () => openTextEditor());
view.listen(document,'click',e=>{
  if(e.target.closest('.pagenav-home') && !e.metaKey && !e.ctrlKey && !e.shiftKey){
    e.preventDefault();
    if(!view.loading)openTextEditor(true);
  }
},true);
view.listen(document,'keydown',e=>{
  if(!editMode || document.querySelector('dialog[open]') || e.isComposing)return;
  if(e.key==='Escape' && !fix.busy)endEdit();
  if(e.key==='Enter' && (e.metaKey||e.ctrlKey)){e.preventDefault();$('ok').click()}
});
$('fix').onclick=()=>correctText(editor.read().text);
$('fix-undo').onclick=()=>{
  if(!fix.original || fix.busy)return;
  editor.write(fix.original,editor.read().styles);
  fix.result='';
  fix.skip=true;
  $('fix-undo').hidden=true;
};
$('src').addEventListener('input',()=>{
  fix.skip=false;
  if(fix.result && editor.read().text!==fix.result){
    fix.result='';
    $('fix-undo').hidden=true;
  }
});

$('ok').addEventListener('click', async () => {
  if (fix.busy || !editMode || view.loading) return;
  let {text,styles}=editor.read();
  if (!text) { setFixState('先粘贴一段英文文本', true); $('src').focus(); return; }
  const unchanged=editMode!=='new' && text===originalRows.text;
  if(unchanged && String(styles)===String(originalRows.styles)){endEdit();return}
  if(!unchanged && AI.configured && !fix.skip && text.length>=20 && fix.result!==text){
    $('ok').textContent='纠错中…';
    const result=await correctText(text);
    $('ok').textContent='分析';
    if(!view.active || !editMode)return;
    if(result)text=result;
  }
  if(unchanged)text=state.doc.text;
  const keep=editMode==='keep';
  let id='', title;
  try {
    const parent=keep ? archiveCurrent() : null;
    if(keep && !parent)throw Error('未能保存原稿');
    if(keep || editMode==='replace'){
      const prior=getHistory(draftHistId);
      const payload=unchanged ? withExamWords(buildSheet()) : {
        v:1,source:text,usageId:fix.usageId,createdAt:new Date().toISOString(),
        freq:state.freq,words:[],phrases:[],sentences:[],custom:[]
      };
      payload.sourceStyles=styles;
      title=keep ? (parent.title.slice(0,110)+' · 修订稿') : prior?.title || deriveTitle(payload);
      if(keep)payload.createdAt=new Date().toISOString();
      if(unchanged && prior?.payload.examDraft)payload.examDraft=prior.payload.examDraft;
      const rec=saveHistory({id:keep?'':draftHistId,title,payload,branchOf:parent?.id});
      id=rec.id;
      historyDrawer.refresh();
    }
  } catch(err) {
    tip('未能保存，编辑内容仍在：'+err.message);
    return;
  }
  endEdit();
  draftHistId=id;
  historyDrawer.setCurrent(id);
  if(unchanged) {
    state.sourceStyles=styles;
    applySourceStyles();
    if(keep)state.createdAt=getHistory(id).payload.createdAt;
  } else boot(text,fix.usageId,false,styles);
  if(title)state.printTitle=title;
  // 刷新时优先恢复刚保存的文稿，不再重复打开来源链接。
  if(location.search)history.replaceState(history.state,'',location.pathname);
  saveDraftNow();
  if(keep)tip('已保留原稿，正在使用修订稿');
});
function boot(text,id,restored=false,styles=[]) {
  state.sourceStyles=Array.isArray(styles)?styles:[];
  if (following) setFollowing(false);
  state.printTitle = null; state.note=''; state.custom=[]; state.createdAt=null;state.savedExam=null;
  state.auto.clear();
  AI.grammar.clear();AI.tr.clear();AI.pendingT.clear();AI.pendingS.clear();AI.missT.clear();AI.missS.clear();
  AI.pendingG.clear();AI.missG.clear();tries.clear();
  sentenceJobs.clear();
  review?.dispose();
  AI.forced.clear();
  if (picker.open) closePicker();
  occurrences.clear();
  state.doc = tokenizeDocument(text, { dict });
  for(const t of state.doc.tokens)if(t.kind==='word'){
    if(!occurrences.has(t.base))occurrences.set(t.base,[]);
    occurrences.get(t.base).push(t.gi);
  }
  review = createReview({
    doc: state.doc, dict,
    selected: () => practice ? [] : [...state.words.values()].filter(w=>!AI.forced.has(w.base)).flatMap(reviewTargets),
    available: () => reviewOnline,
    changed: () => { laterRail(); queueDraftSave(); },
  });
  lightKey='';
  state.words.clear();
  state.phrases.clear();
  state.sentences.clear();
  state.recent = [];
  state.focus = null;
  state.bands = new Set();
  ctxCache.clear();
  usageId = useArticle(id);
  renderAi();
  syncSeg();
  renderDoc();
  decorateWelcome();
  if (!restored) { repaintMarks(); renderRail(); }
  scrollEl.scrollTop = 0;
}

// 演示用：预置几条选中项，方便截图与评审
function seedShowcase() {
  const want = ['everyone', 'prevail', 'resilience', 'redemption'];
  for (const t of state.doc.tokens) {
    if (t.kind === 'word' && want.indexOf(t.base) >= 0 && !state.words.has(t.base)) {
      state.words.set(t.base, { base: t.base, pos: t.pos, gis: occurrencesOfBase(t.base), via: null });
      remember('w', t.base);
    }
  }
  const text = state.doc.text;
  const pi = text.toLowerCase().indexOf('by the end of');
  if (pi >= 0) {
    const gis = state.doc.tokens.filter((t) => t.start >= pi && t.end <= pi + 'by the end of'.length).map((t) => t.gi);
    if (gis.length) {
      const p = preparePhrase(state.doc, { text: text.slice(pi, pi + 13), gis });
      state.phrases.set(phraseKey(p), p);
      remember('p', phraseKey(p));
    }
  }
  const si = text.toLowerCase().indexOf('people who generate');
  if (si >= 0) {
    const t = state.doc.tokens.find((x) => x.start === si && x.kind === 'word');
    const s = t && sentenceAt(t.gi);
    if (s) { state.sentences.set(s.key, s); remember('s', s.key); }
  }
  paint();
  renderRail();
}

// ---- 历史记录：抽屉本体在 history-drawer.js，本页只负责「点了原地翻一页」 ----
// 当前这一份在历史里的 id：有 id 再存就是覆盖，不会多出一条
let draftHistId = '';

const historyDrawer = view.drawer = mountHistoryDrawer({
  onPick(item) { openHistoryItem(item); },
  canKeep: hasSomethingToKeep,
  onCreate(kind) {
    if(editMode){tip("请先分析或取消编辑");return}
    if (kind === 'keep') {
      try {
        archiveCurrent();
      } catch (err) {
        tip('没存上：' + String(err.message || err));
        return;
      }
    }
    // 新建 = 回同一页但清掉草稿：?new=1 会让 init 走 clearSelectDraft
    location.href = '/public/select.html?new=1';
  },
});

// 浏览器后退可能直接恢复缓存的页面，不能用旧编号覆盖刚保存的草稿。
view.leave = () => {
  practice?.stop();
  stopDivider();
  clearTimeout(revealTimer);
  stopRows();
  // Save a text anchor as well as pixels. The same scrollTop can point to
  // a different paragraph after a rotation while this view is parked.
  view.readAnchor=null;
  if(scrollEl.scrollTop>0 && tokenSpans.size){
    const y=scrollEl.getBoundingClientRect().top;
    let lo=0,hi=tokenSpans.size;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(spanOf(mid)?.getBoundingClientRect().bottom<=y)lo=mid+1;
      else hi=mid;
    }
    const node=spanOf(lo);
    if(node)view.readAnchor={gi:lo,offset:node.getBoundingClientRect().top-y};
  }
  view.docSize=[docEl.offsetWidth,docEl.offsetHeight,getComputedStyle(docEl).fontSize];
  if(paintFrame){
    view.repaint=true;
    cancelAnimationFrame(paintFrame);
    paintFrame=0;
  }
  clearTimeout(draftTimer);
  mixLight();
  dock.closeAll();
  saveDraftNow();
};
view.resume = resized => {
  queueEditorFit();
  restoreActions();
  const [w,h,font]=view.docSize;
  if(resized || view.repaint || w!==docEl.offsetWidth || h!==docEl.offsetHeight || font!==getComputedStyle(docEl).fontSize){
    view.repaint=false;
    repaintMarks();
    const anchor=view.readAnchor;
    const node=anchor && spanOf(anchor.gi);
    if(node){
      const delta=node.getBoundingClientRect().top-scrollEl.getBoundingClientRect().top-anchor.offset;
      view.scroll[view.scrollers.indexOf(scrollEl)]=scrollEl.scrollTop+delta;
    }
  }

  renderAi();
  refreshLight();
  restoreMeta();
};
view.listen(window,'pageshow', e => { if(e.persisted)restoreMeta(); });
function restoreMeta() {
  const p = loadSelectDraft()?.payload;
  if (!p || p.usageId !== usageId) return;
  draftHistId = p.historyId || '';
  state.printTitle = p.printTitle; state.note=p.note; state.custom=p.custom||[];
  historyDrawer.setCurrent(draftHistId);
  let updated=false;
  for(const [kind,rows,values] of [['p',p.phrases,state.phrases],['s',p.sentences,state.sentences]]){
    for(const row of rows||[]){
      if(!row.versions?.entry)continue;
      const w=[...values.values()].find(x=>x.text===row.text && (row.sentenceKey==null||x.key===row.sentenceKey));
      if(w){w.versions=row.versions;installVersion(kind,w,{...row,source:row.contextSource});updated=true}
    }
  }
  if(updated)renderRail();
}

function hasSomethingToKeep() {
  return state.words.size + state.phrases.size + state.sentences.size + (state.custom?.length||0) > 0;
}

// 「保留并存档」：把选词台这一刻的状态写成一份历史记录，标题跟清单页一致
function archiveCurrent() {
  const payload = withExamWords(buildSheet());
  const exam=readJSON(sessionStorage,'exam-v1');
  if(exam && exam.usageId===payload.usageId && (exam.historyId||'')===draftHistId &&
     exam.source===payload.source && exam.selection===selectionKey(payload))payload.examDraft=exam;
  const rec = saveHistory({ id: draftHistId, title: payload.printTitle || deriveTitle(payload), payload });
  if (!rec) return null;
  draftHistId = rec.id;
  historyDrawer.setCurrent(rec.id);
  historyDrawer.refresh();
  return rec;
}

function openHistoryItem(item) {
  if(editMode){tip("请先分析或取消编辑");return}
  if (!item || !item.id) return;
  try {
    const got = getHistory(item.id);
    if (!got || !got.payload) throw new Error('这份记录不在这台设备上了');
    const payload = got.payload;
    payload.title = got.title || payload.title;
    draftHistId = got.id;
    historyDrawer.setCurrent(got.id);
    flipTo(() => { restorePayload(payload); queueDraftSave(); });
    // 归档栏留着，方便接着翻下一篇；要收起就再点左上角按钮
  } catch (err) {
    tip('这一页打不开：' + String(err.message || err));
  }
}

// 先更新内容，再淡入。点击另一条历史时取消上一段动画，避免旧计时器覆盖新选择。
let turn;
function flipTo(fn) {
  turn?.cancel();
  fn();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    turn = scrollEl.animate([{ opacity: .45, transform: 'translateX(8px)' },
      { opacity: 1, transform: 'none' }], { duration: 180, easing: 'ease-out' });
  }
}

// 在原文里找回短语位置；带省略号的短语（take … into account）按头尾两段定位
function phraseInDoc(text, gap) {
  const saved = restoreSelection(state.doc, text, gap);
  if (saved) return saved;
  if (/…|\.{3}/.test(text)) {
    const found = restoreGap(state.doc.tokens, text, gap);
    if (found) return found;
  }
  const start = state.doc.text.toLowerCase().indexOf(text.toLowerCase());
  if (start < 0) return null;
  const gis = state.doc.tokens.filter(t => t.kind === 'word' && t.end > start &&
    t.start < start + text.length).map(t => t.gi);
  return gis.length ? { gis } : null;
}

// 把一份清单数据装回选词台：原文重新分词，再按 base / 原文片段重建选中态。
// 历史归档和会话草稿都走这里，区别只在「要不要重新分词、要不要提示」。
function applyPayload(payload, { announce = true, skipBoot = false } = {}) {
  if (!payload || (!payload.source && !payload.custom?.length)) { if (announce) tip('这份清单没有原文，打不开'); return false; }
  // 同一页里翻历史，段落/句子的 key 会重复：先清掉上一页的语法与译文，防串页
  AI.grammar.clear();
  AI.tr.clear();
  AI.pendingS.clear();
  AI.pendingT.clear();
  AI.missS.clear();
  AI.missT.clear();
  if(freqSource(payload.freq))state.freq=payload.freq;
  if (!skipBoot) boot(payload.source,payload.usageId,true,payload.sourceStyles);
  state.savedExam=Array.isArray(payload.marks)?payload:null;
  state.printTitle = payload.printTitle || payload.title;
  state.note = payload.note || '';
  state.custom = payload.custom || [];
  state.createdAt = payload.createdAt;
  // 清单自带词频来源：翻历史或退回草稿时按它恢复，纸面符号与右栏词频行才对得上
  if (freqSource(payload.freq)) state.freq = String(payload.freq);
  syncSeg();

  for (const savedWord of payload.words || []) {
    const w=savedWord.selectionWord||savedWord;
    const base = String(w.base || '').trim();
    if (!base) continue;
    const gis = occurrencesOfBase(base);
    const first = gis.length ? state.doc.tokens[gis[0]] : null;
    const pos = (!gis.length && w.via && !["manual","dictionary"].includes(w.contextSource) && dict?.posOf(base)) || normalizePos(w.abbr) || normalizePos(w.pos) || (first && first.pos) || '?';
    const via = w.via && w.via.from ? { rel: w.via.rel || 'r', from: String(w.via.from) } : null;
    const gi = gis.includes(w.gi) ? w.gi : gis[0];
    const contextSense = (w.contextSource==='manual' || w.contextSource==='dictionary' && !gis.length || gis.length && ['ai','local'].includes(w.contextSource)) && w.items?.length
      ? { items:w.knowledge?.length?w.knowledge.filter(k=>k.pos===pos).map(k=>k.definition):w.items, abbr:w.abbr, pos, source:w.contextSource } : null;
    const restoredOn = contextSense && (payload.mergedExam || payload.marks) && Array.isArray(w.on) ? w.on : null;
    // 同一份旧草稿的补义可临时展示，不能拿全局同名单词缓存当本句的语境义。
    const previousGloss = !contextSense && gis.length && w.items?.length && !dict?.has(base)
      ? {abbr:w.abbr, pos, items:w.items, shown:w.items, ai:Boolean(w.ai), more:0, open:true} : null;
    const occurrenceSenses={};
    for(const index of gis){
      const value=w.occurrenceSenses?.[index];
      if(value?.items?.length && Array.isArray(value.items) && value.items.every(x=>typeof x==='string'))
        occurrenceSenses[index]={...value,pos:normalizePos(value.pos)||normalizePos(value.abbr)};
    }
    state.words.set(base, { base, pos, gis, gi, via, curated:w.curated,knowledge:w.knowledge,removed:w.removed,versions:w.versions,contextSense:contextSense||occurrenceSenses[gi], restoredOn, previousGloss, occurrenceSenses });
    // 词库查不到、或当初由 AI/手工补的释义，翻回来还得有
    const glossText = Array.isArray(w.items) ? w.items.join('；') : '';
    if ((!w.via || gis.length) && !contextSense && glossText && (w.ai || !(dict && dict.has(base)))) {
      AI.gloss.set(base, { zh: glossText, pos: w.pos || pos || '' });
    }
    if (gis.length) remember('w', base);
  }

  for (const ph of payload.phrases || []) {
    const text = String(ph.text || '').trim();
    if (!text) continue;
    const found = phraseInDoc(text, ph.gap);
    if (!found) continue;
    const p = preparePhrase(state.doc, { ...found, text, versions:ph.versions }, ph);
    const key = phraseKey(p);
    state.phrases.set(key, p);
    remember('p', key);
  }

  for (const s of payload.sentences || []) {
    const text = String(s.text || '').trim();
    if (!text) continue;
    let at = state.doc.text.indexOf(text);
    // 带引号或括号的句子起点可能是标点，取匹配范围内的首词。
    let first = at >= 0 ? state.doc.tokens.find(t => t.start >= at && t.start < at + text.length && t.kind === 'word') : null;
    if (!first) {
      // 句子在清单里可能被截断：拿前几个词去正文里对齐
      const keyWords = text.split(/\s+/).slice(0, 6).filter(Boolean);
      const needle = keyWords.join(' ').toLowerCase();
      const idx = needle ? state.doc.text.toLowerCase().indexOf(needle) : -1;
      if (idx >= 0) first = state.doc.tokens.find((t) => t.start === idx && t.kind === 'word');
    }
    if (!first) continue;
    let sent = sentenceAt(first.gi);
    if(s.sentenceKey){
      const [p,i]=s.sentenceKey.split(':').map(Number), original=state.doc.paragraphs[p]?.sentences[i];
      if(original?.text.trim()===text)sent=sentenceAt(original.tokens[0].gi);
    }
    if (!sent) continue;
    sent.versions=s.versions;sent.source=s.contextSource;
    if (s.grammar) AI.grammar.set(sent.key, normalizeGrammar(s.grammar, sent.text));
    if (s.zh) AI.tr.set(sent.key, String(s.zh));
    state.sentences.set(sent.key, sent);
    remember('s', sent.key);
  }

  // 翻到的那一页里，原来展开的那条可能不在了
  if (state.focus) {
    const bag = state.focus.kind === 'w' ? state.words : state.focus.kind === 'p' ? state.phrases : state.sentences;
    if (!bag.has(state.focus.key)) state.focus = null;
  }
  paint();
  renderRail();
  if (announce) tip('已翻到：' + String(payload.title || '这一页').slice(0, 40));
  return true;
}

function restorePayload(payload) {
  return applyPayload(payload);
}

view.loading=true;
(async () => {
  const q = new URLSearchParams(location.search);
  const text = q.get('text') || '';
  const isNew = q.has('new');
  const showcase = q.get('showcase');
  const histId = q.get('hist') || '';
  visit('select');
  // 抽屉先挂好（历史那颗按钮已经绑上监听），再把按钮搬进左上角的导航栈
  mountPageNav({active:'select'});
  view.guard=e=>{
    if(editMode){e.preventDefault();tip("请先分析或取消编辑");return}
    if(e.target.closest('a[href="/public/exam.html"]')){e.preventDefault();enterExam()}
  };
  // 只有「一个参数都没带」才算退回上一页；带 text/new/showcase/bands 都是要开新内容
  const wantsNew = Boolean(isNew || histId || text || showcase || q.get('bands') || q.get('mode') || q.get('src'));
  if (isNew && !text) clearSelectDraft();
  const draft = wantsNew ? null : loadSelectDraft();
  aiLoad();
  const paste = q.has('paste') || isNew;
  const empty = !draft?.text && !text && !histId && !showcase && !draft?.payload?.custom?.length;
  if (empty) {
    welcome.hidden=false;
    greet();
    docEl.textContent=greetingText;
  }
  if (paste || empty) {
    $('ok').disabled = true;
    $('fix').disabled = true;

    if(q.has('paste')) history.replaceState(null, '', location.pathname);
  }
  if(draft?.text || text){
    docEl.classList.add('loading-text');
    docEl.textContent=draft?.text||text;
  }
  const status = aiStatus();
  await loadDict();
  docEl.classList.remove('loading-text');
  if (paste || empty) {
    await status;
    $('ok').disabled = false;
    $('fix').disabled = false;

  }
  // 来源优先级：URL ?src= > 上次用过的 > 默认高考；草稿里的来源在 restoreDraft 里再覆盖一次
  const wantSrc = q.get('src') || readJSON(localStorage, SRC_KEY, '');
  if (freqSource(wantSrc)) state.freq = String(wantSrc);
    syncSeg();
  if (empty) loadExample();
  else if (!draft && !histId) boot(text || (showcase ? DEMO_TEXT : ''));
  if (draft && !empty) {
    // 从考查/清单退回来：原文、选中态、档位、考试词表都按上次的样子还原
    restoring = true;
    try { restoreDraft(draft); } finally { restoring = false; }
    if (!paste && draft.text) tip('已回到上次的选词');
  }
  // ?mode=mid 单档；?bands=low,out 多个档位叠加（截图与回归用）
  const pick = (q.get('bands') || q.get('mode') || '').split(',').filter((m) => MODES.has(m));
  if (showcase) seedShowcase();
  if (pick.length) applyAuto(new Set(pick));
  if (histId) {
    // 从考查/清单页点历史条目回来：直接打开那一页，不走草稿
    const item = getHistory(histId);
    if (item && item.payload) {
      item.payload.title=item.title;
      restoring = true;
      try { restorePayload(item.payload); } finally { restoring = false; }
      draftHistId = histId;
      historyDrawer.setCurrent(histId);
      queueDraftSave();
    } else {
      tip('这份记录不在这台设备上了');
    }
  }
  if (view.active && !state.doc && !state.custom?.length) loadExample();
  if (paste) openTextEditor(true);
})().finally(()=>{view.loading=false});

view.listen(window,'folio-title',({detail})=>{if(detail.id===draftHistId)state.printTitle=detail.title});
view.listen(window,'folio-settings-return',()=>aiStatus());
}
