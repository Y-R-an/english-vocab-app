import {saveHistory} from './local-history.js';
import {curate,hydrate,filters,manage,pushVersion} from './vocabulary.js';
import {updateLight} from './ambient.js';
import {clusters,parts,scopedSections} from './custom.js';
import { preparePhrases, resolvePhrases } from '/src/phrase-context.js';
import { mountWatermark, paintWatermarks } from './watermark.js';
import { mountTokenMeter } from './token-meter.js';
import { notify } from './notice.js';
import { todayTitle, footer, mountSettings, shuffledOrder } from './sheet-settings.js';
import { segmentMarks } from '/src/ai.js';
import { tokenizeSentence } from '/src/tokenizer.js';
import { pickSentenceBlanks } from '/src/blanks.js';
import { callAi, isByok } from './ai-config.js';
import { esc, readJSON } from './lib/store.js';
import { visit } from './flow.js';
import { mountHistoryDrawer } from './history-drawer.js';
import { mountPageNav } from './pagenav.js';
import { mountActionDock } from './action-dock.js';

export function mount(view) {
const $ = view.get;

const historyDrawer = view.drawer = mountHistoryDrawer({
  keepCopy: false,
  onCreate() {
    location.href = '/public/select.html?new=1';
  },
  onPick(item) {
    if (item && item.id) location.href = '/public/select.html?hist=' + encodeURIComponent(item.id);
  },
});

const pagesWrap = $('pages');
const page = $('page');
const colL = $('colL');
const colR = $('colR');
const ruler = $('ruler');
const cols = $('cols');


const REL_LABEL = { s: '近义', f: '同族', a: '反义', r: '相关' };
const PC_GROUP = { n: 'n', v: 'v', adj: 'adj', adv: 'adv', pron: 'pron', det: 'other', prep: 'other', conj: 'other', num: 'other', aux: 'other', modal: 'other', rel: 'other' };
const SENSES = 2;                  // 默认只印两条义项
const openSenses = new Set();      // 这一份清单里点了「+N」的词
// 背诵 / 默写；默写里每条词、每个短语都能点一下换方向
let mode = new URLSearchParams(location.search).get('mode') === 'dict' ? 'dict' : 'recite';
const order = new Map();
const shuffled = () => mode === 'dict' && $('shuffle-items').checked;
const showTargets = () => mode === 'recite' && $('underline-targets').checked;

function sectionItems(section, items) {
  if (!shuffled()) return items;
  if (order.get(section)?.length !== items.length) order.set(section, shuffledOrder(items.length));
  return order.get(section).map(i => items[i]);
}

function answer(text, selected) {
  return selected && showTargets() ? '<span class="exam-target">' + esc(text) + '</span>' : esc(text);
}

let blankFunc = true;              // 句子里的介词、代词、关系词也挖空
const dirFlip = new Map();         // key: base 或 'p:' + 短语 → 'c2e' | 'e2c'

const dirOf = (w) => dirFlip.get(w.base) || (w.dir === 'c2e' ? 'c2e' : 'e2c');

// 空位宽度的口径：手写字比印刷字宽，英文按每字母 0.75em、中文按每字 1.6em 给，
// 再夹在一个能看的区间里——太窄写不下，太宽会把词条挤成两行。
const em = (v, lo, hi) => Math.max(lo, Math.min(hi, v)).toFixed(1) + 'em';
const blankEl = (len, title) => '<span class="blank" style="width:' + em(len * 0.75, 2.8, 16) + '" title="' + esc(title) + '"></span>';
const blankWord = (word) => '<span class="wt blank" style="width:' + em(word.length * 0.85, 4, 17) + '" title="' + esc(word) + '"></span>';
const blankZh = (text) => '<span class="blank" style="width:' + em(String(text || '').length * 1.5, 6, 13) + '" title="' + esc(text) + '"></span>';
const pcOf = (p) => PC_GROUP[p] || 'x';

const sheet = readJSON(sessionStorage, 'sheet-v1', null);
updateLight(sheet?.words||[]);
if(sheet)sheet.custom=scopedSections(sheet.custom);
preparePhrases(sheet);
if (sheet?.phrases?.length) resolvePhrases(sheet.phrases, null);
historyDrawer.setCurrent(sheet?.historyId);
mountTokenMeter()(sheet?.usageId);
// 考查编辑器勾过的位置：'w0:en' | 'w0:s1' | 'p2:zh' | 's3'。有它就是「按勾选挖空」，没有就退回按问法自动决定。
const marks = sheet && Array.isArray(sheet.marks) && (sheet.mergedExam || sheet.marks.length) ? new Set(sheet.marks) : null;
// 清单里的词 -> 档位；句子里没显式勾过词时，用它挑默认留空的几个词
const bandByBase = new Map();
for (const w of (sheet && sheet.words) || []) if (w.base) bandByBase.set(String(w.base).toLowerCase(), w.band || null);
const bandOfBase = (base) => bandByBase.get(String(base || '').toLowerCase()) || null;

// 句子里的词可以被单独勾选留空（考查编辑器的 uid:wN），没勾过就按清单词 + 介词代词兜底
const sentWordMarks = (uid) => {
  if (!marks || !uid) return null;
  const pre = uid + ':w';
  const out = new Set();
  for (const k of marks) if (k.startsWith(pre)) out.add(Number(k.slice(pre.length)));
  return out.size || sheet.mergedExam ? out : null;
};

function tokensOf(s) {
  try { return tokenizeSentence(s.text, 0, s.text.length); } catch { return []; }
}

// 一句话最终怎么挖：整句进不进清单、哪几个词留空、留空的是哪几个词
function sentencePlan(s) {
  const toks = tokensOf(s);
  const wm = sentWordMarks(s.uid);
  const included = !marks || marks.has(s.uid || '');
  // 只有旧版未标记的句子才需要在清单页推算留空。
  const fallback = included && !wm ? pickSentenceBlanks(toks, { bandOf: bandOfBase, wantFunc: blankFunc }) : null;
  const blanks = [], occurrences = [];
  const seen = new Map();
  const items = toks.map((t, gi) => {
    if (t.kind !== 'word') return { t, gi, blank: false };
    const blank = included && (wm ? wm.has(gi) : fallback.has(gi));
    const word = t.text.toLowerCase();
    seen.set(word, (seen.get(word) || 0) + 1);
    if (blank) { blanks.push(t.text); occurrences.push(seen.get(word)); }
    return { t, gi, blank };
  });
  return { included, items, blanks, occurrences };
}

// 译文对齐：句子里挖了空，就在中文译文对应处画下划线。key 是句子 uid
const AL = new Map();
const alPending = new Set();
const alFail = new Set();
let aligning = false;

async function alignOne(s, plan) {
  const key = s.uid || s.text;
  if (!key || AL.has(key) || alPending.has(key) || alFail.has(key)) return false;
  alPending.add(key);
  try {
    // 对齐接口每次最多接收 12 个词。保留每批的位置和编号，后续批次沿用同一份译文。
    let zh = s.zh?.trim() || '';
    const spans = [];
    for (let offset = 0; offset < plan.blanks.length; offset += 12) {
      const j = await callAi({
        task: 'align', sentence: s.text, reference: zh,
        blanks: plan.blanks.slice(offset, offset + 12), occurrences: plan.occurrences.slice(offset, offset + 12),
      }).catch(() => null);
      if (!j?.ok || !j.data?.zh || (zh && zh !== j.data.zh) || !Array.isArray(j.data.spans)) continue;
      zh = j.data.zh;
      for (const span of j.data.spans) spans.push({ ...span, i: Number(span.i) + offset });
    }
    if (!spans.length) { alFail.add(key); return false; }
    AL.set(key, { zh, spans: spans.sort((a,b) => a.start - b.start) });
    return true;
  } catch {
    alFail.add(key);
    return false;
  } finally {
    alPending.delete(key);
  }
}

async function runAlignPass() {
  if (!view.active || aligning || mode !== 'dict' || !sheet) return;
  aligning = true;
  try {
    const todo = (sheet.sentences || []).filter((s) => {
      if (!s.text) return false;
      const key = s.uid || s.text;
      return !AL.has(key) && !alFail.has(key) && sentencePlan(s).blanks.length > 0;
    }).slice(0, 4);
    if (!todo.length) return;
    const done = await Promise.all(todo.map((s) => alignOne(s, sentencePlan(s))));
    if (done.some(Boolean)) run();
    else if (todo.length === 4) setTimeout(runAlignPass, 0);
  } finally {
    aligning = false;
  }
}

// 译文里的空位：中文一个字不删，只在 AI 指认的那段字下面画线
function zhWithHoles(zh, spans, count) {
  let out = '';
  let last = 0;
  for (const sp of spans || []) {
    const start = Number(sp.start);
    const end = Number(sp.end);
    if (!(start >= last) || !(end > start) || end > zh.length) continue;
    const n = Number(sp.i);
    const tip = '对应第 ' + (n + 1) + ' 个空（共 ' + count + ' 个）';
    out += esc(zh.slice(last, start));
    out += '<span class="zh-hole" data-hole="' + n + '" title="' + tip + '">' + esc(zh.slice(start, end)) + '</span>';
    last = end;
  }
  return out + esc(zh.slice(last));
}

// 词按「树」的顺序排：根词后面紧跟由它延伸出来的词，一层压一层（纸面只显示两级）
function orderWords(words) {
  const byBase = new Map(words.map((w) => [w.base, w]));
  const kids = new Map();
  const roots = [];
  for (const w of words) {
    if (w.via && w.via.from && byBase.has(w.via.from)) {
      if (!kids.has(w.via.from)) kids.set(w.via.from, []);
      kids.get(w.via.from).push(w);
    } else roots.push(w);
  }
  const out = [];
  const walk = (w, depth, seen) => {
    if (seen.has(w.base)) return;
    seen.add(w.base);
    out.push({ ...w, depth: Math.min(depth, 1) });
    for (const k of kids.get(w.base) || []) walk(k, depth + 1, seen);
  };
  const seen = new Set();
  for (const r of roots) walk(r, 0, seen);
  for (const w of words) if (!seen.has(w.base)) walk(w, 0, seen);
  return out;
}

// 清单页也自己补一次：万一是直接打开这一页（没经过考查编辑器），缺的释义/译文/句法照样补上
async function fillMissing() {
  if (!sheet) return false;
  if (!sheet.words?.some(w=>!w.contextPending&&!w.items?.length) &&
      !sheet.sentences?.some(s=>!s.zh||!s.grammar) &&
      !sheet.phrases?.some(p=>p.ctx&&!p.zh))return false;
  if (!isByok()) {
    try {
      const st = await (await fetch('/api/ai/status')).json();
      if (!st || !st.configured) return false;
    } catch { return false; }
  }
  const post = async (body) => callAi(body);
  const jobs = [];
  for (const w of sheet.words || []) {
    if (w.contextPending || !w.base || (w.items || []).some((t) => String(t).trim())) continue;
    jobs.push((async () => {
      const j = await post({ task: 'gloss', items: [{ w: w.base, ctx: '' }] });
      const it = (j.items || []).find((x) => x && String(x.w).toLowerCase() === w.base.toLowerCase());
      if (!it || !it.zh) return false;
      w.items = String(it.zh).split(/[；;]/).map((t) => t.trim()).filter(Boolean);
      w.on = w.items.map((_, i) => i < 2);
      if (!w.abbr && it.pos) w.abbr = it.pos + '.';
      w.ai = true;
      return true;
    })());
  }
  if (sheet.phrases?.some(p => p.ctx && !p.zh)) {
    jobs.push(resolvePhrases(sheet.phrases.filter(p=>!p.zh), post).then(() => true));
  }
  for (const s of sheet.sentences || []) {
    if (!s.text) continue;
    if (!s.grammar) {
      jobs.push((async () => {
        const j = await post({ task: 'grammar', sentence: s.text });
        if (!j.data) return false;
        s.grammar = j.data;
        return true;
      })());
    }
    if (!(s.zh || '').trim()) {
      jobs.push((async () => {
        const j = await post({ task: 'translate', sentences: [s.text] });
        const it = (j.items || [])[0];
        if (!it || !it.zh) return false;
        s.zh = it.zh;
        return true;
      })());
    }
  }
  if (!jobs.length) return false;
  const done = await Promise.all(jobs.map((p) => p.catch(() => false)));
  if (!done.some(Boolean)) return false;
  if(view.signal.aborted || (!view.active && view.stale()))return false;
  try { sessionStorage.setItem('sheet-v1', JSON.stringify(sheet));
    savedSheet=sessionStorage.getItem('sheet-v1'); } catch { /* 存不下就算了 */ }
  return true;
}

function secEl(title) {
  const d = document.createElement('div');
  d.className = 'sec';
  d.textContent = title;
  return d;
}

function wordEl(w) {
  const el = document.createElement('div');
  el.className = 'ent';
  el.dataset.depth = String(shuffled() ? 0 : w.depth || 0);
  el.dataset.key = w.base;
  const dict = mode === 'dict';
  const uid = w.uid || '';
  const all = w.items || [];
  // 考查编辑器会带 on 数组：勾进清单的义项才印，默认前两条
  const on = Array.isArray(w.on) && w.on.length === all.length ? w.on : null;
  const open = !on && openSenses.has(w.base);
  const dir = dirOf(w);
  const testWord = marks ? marks.has(uid + ':en') : dir === 'c2e';
  // 保留原义项下标来匹配留空。旧清单中一个字段也可能包含多个分号分隔的义项。
  const groups = new Map();
  all.forEach((value, i) => {
    if (on ? on[i] === false : !open && i >= SENSES) return;
    const testSense = marks ? marks.has(uid + ':s' + i) : dir !== 'c2e';
    const pos = w.knowledge?.[i]?.pos || w.pos || '';
    for (const part of String(value).split(/[；;]/)) {
      const text = part.trim();
      if (!text) continue;
      if (!groups.has(pos)) groups.set(pos, []);
      groups.get(pos).push(dict && testSense ? blankZh(text) : answer(text, testSense));
    }
  });
  if (!groups.size) groups.set('', ['待补释义']);
  const more = on || all.length <= SENSES
    ? ''
    : '<button class="more" data-key="' + esc(w.base) + '" title="' + (open ? '收起，只留两条' : '展开全部 ' + all.length + ' 条释义') + '">' +
      (open ? '−' : '+' + (all.length - SENSES)) + '</button>';
  // 每个词性独占一行，分号只连接同组内实际印出的义项。
  const gloss = [...groups].map(([pos, terms], index) => {
    const abbr = pos === w.pos && w.abbr ? w.abbr : pos + '.';
    const label = pos ? '<b class="p pc-' + pcOf(pos) + '">' + esc(abbr) + '</b>' : '';
    const senses = terms.map((term, i) =>
      '<span class="sense">' + term + (i < terms.length - 1 ? '；' : '') + '</span>'
    ).join('');
    return '<span class="pos-row">' + label + '<span class="gt">' + senses +
      (index === groups.size - 1 ? more : '') + '</span></span>';
  }).join('');
  const via = mode==='recite' && !shuffled() && w.via && w.depth
    ? '<span class="via">' + esc(REL_LABEL[w.via.rel] || '延伸') + ' · 由 <b>' + esc(w.via.from) + '</b></span>'
    : '';
  const left = dict && testWord ? blankWord(w.base) : '<span class="wt">' + answer(w.base, testWord) + '</span>';
  el.innerHTML = '<div class="line"><span class="w">' + left + via + '</span>' +
    '<span class="g">' + gloss + '</span></div>';
  if (dict && !marks) {
    el.classList.add('flip');
    el.dataset.dir = dir;
    el.title = '点一下换成' + (dir === 'c2e' ? '给英文写中文' : '给中文写英文');
  }
  return el;
}

function phraseEl(p) {
  const el = document.createElement('div');
  el.className = 'ent';
  el.dataset.depth = '0';
  const dict = mode === 'dict';
  const uid = p.uid || '';
  const partial = sentWordMarks(uid);
  const dir = dirFlip.get('p:' + (p.uid || p.text)) || (p.zh ? 'c2e' : 'e2c');
  const testEn = marks ? marks.has(uid + ':en') : dir === 'c2e';
  const testZh = marks ? marks.has(uid + ':zh') : dir === 'e2c';
  let left = '<span class="wt">' + answer(p.text, testEn) + '</span>';
  if (partial?.size) {
    let last = 0;
    let text = '';
    tokensOf(p).forEach((token, i) => {
      text += esc(p.text.slice(last, token.start));
      const selected = token.kind === 'word' && partial.has(i);
      text += dict && selected ? blankEl(token.text.length, token.text) : answer(token.text, selected);
      last = token.end;
    });
    left = '<span class="wt">' + text + esc(p.text.slice(last)) + '</span>';
  } else if (dict && testEn) {
    left = '<span class="wt blank" style="width:' + em(p.text.length * 0.7, 6, 18) + '" title="' + esc(p.text) + '"></span>';
  }
  const right = '<span class="gt">' + (dict && testZh ? blankZh(p.zh || '') :
    answer(p.zh || '待补释义', testZh && !!p.zh)) + '</span>';
  el.dataset.phrase = p.uid || p.text;
  if (dict && !marks) {
    el.classList.add('flip');
    el.dataset.dir = dir;
    el.title = '点一下换方向';
  }
  el.innerHTML = '<div class="line"><span class="w">' + left + '</span><span class="g">' + right + '</span></div>';
  return el;
}

// 默写版句子：每个框选词单独留空，并附整句译文；译文里对应处画下划线（AI 对齐）
function dictSentenceEl(s) {
  const el = document.createElement('div');
  el.className = 'sent dict';
  const plan = sentencePlan(s);
  const key = s.uid || s.text;
  const aligned = plan.blanks.length ? AL.get(key) : null;

  if (!plan.included) {
    el.dataset.blanks = '0';
    el.innerHTML = '<div class="txt">' + esc(s.text) + '</div>' + zhLine(s, null, 0);
    return el;
  }

  let out = '';
  let last = 0;
  for (const it of plan.items) {
    const t = it.t;
    out += esc(String(s.text.slice(last, t.start)));
    last = t.end;
    if (it.blank) {
      out += blankEl(t.text.length, t.text);
      continue;
    }
    out += esc(t.text);
  }
  out += esc(String(s.text.slice(last)));
  el.dataset.blanks = String(plan.blanks.length);
  el.innerHTML = '<div class="txt">' + out + '</div>' + zhLine(s, aligned, plan.blanks.length);
  return el;
}

// 默写句的译文：对齐过的把空位画成下划线，没对齐就照印整句译文
function zhLine(s, aligned, holes) {
  if (aligned) return '<div class="zh">' + zhWithHoles(aligned.zh, aligned.spans, holes) + '</div>';
  if (!s.zh) {
    return holes > 0
      ? '<div class="zh pending">译文待补（配置 AI 后自动生成，空位在译文中会画下划线）</div>'
      : '<div class="zh pending">译文待补（配置 AI 后自动生成）</div>';
  }
  return '<div class="zh' + (holes > 0 ? ' plain' : '') + '">' + esc(s.zh) + '</div>';
}

function sentenceEl(s) {
  if (mode === 'dict') return dictSentenceEl(s);
  const el = document.createElement('div');
  el.className = 'sent';
  const g = s.grammar;
  // 按字符位置叠加考查标记，保留原有语法标注，避免同一个词出现多次时误划。
  const targets = showTargets() ? sentencePlan(s).items.filter(item => item.blank).map(item => item.t) : [];
  const body = segmentMarks(s.text, g).map(seg => {
    const end = seg.start + seg.text.length;
    let offset = seg.start;
    let html = '';
    for (const t of targets) {
      if (t.start >= end) break;
      if (t.end <= offset) continue;
      const start = Math.max(t.start, offset);
      html += esc(s.text.slice(offset, start));
      offset = Math.min(t.end, end);
      html += answer(s.text.slice(start, offset), true);
    }
    html += esc(s.text.slice(offset, end));
    return seg.cls ? '<span class="' + esc(seg.cls) + '">' + html + '</span>' : html;
  }).join('');
  const chips = [];
  if (g) {
    for (const c of g.clauses || []) chips.push('<span class="chip">' + esc(c.type) + '</span>');
    for (const c of g.clauses || []) if (c.antecedent) chips.push('<span class="chip dim">先行词 ' + esc(c.antecedent) + '</span>');
    for (const p of g.points || []) chips.push('<span class="chip g-' + p.cat + '">' + esc(p.type) + '</span>');
  }
  const main = g && g.main ? [g.main.subj, g.main.verb, g.main.obj].filter(Boolean).join(' · ') : '';
  el.innerHTML = '<div class="txt">' + body + '</div>' +
    (s.zh ? '<div class="zh">' + esc(s.zh) + '</div>' : '<div class="zh pending">译文待补（配置 AI 后自动生成）</div>') +
    (chips.length ? '<div class="marks">' + chips.join('') + '</div>' : '') +
    (main ? '<div class="main">主干：' + esc(main) + '</div>' : '');
  return el;
}

function buildNodes() {
  const nodes = [];
  const words = sectionItems('words', orderWords((sheet.words || []).filter(w=>!wordFilter?.active() || w.knowledge.some(wordFilter.test))));
  if (words.length) {
    nodes.push(secEl('Words'));
    for (const w of words) nodes.push(wordEl(w));
  }
  const phrases = sectionItems('phrases', sheet.phrases || []);
  if (phrases.length) {
    nodes.push(secEl('Phrases'));
    for (const p of phrases) nodes.push(phraseEl(p));
  }
  const sents = sectionItems('sentences', sheet.sentences || []);
  if (sents.length) {
    nodes.push(secEl('Sentences'));
    for (const s of sents) nodes.push(sentenceEl(s));
  }
  for (const item of sheet.custom || []) {
    if(item.scope!==(mode==='recite'?'recitation':'dictation'))continue;
    nodes.push(secEl(item.title || '自定义栏目'));
    let line;
    const newline=()=>{line=document.createElement('div');line.className='custom-text';nodes.push(line)};
    newline();
    for (const [part,on] of parts(item)) part.split('\n').forEach((text,i)=>{
      if(i)newline();
      if(!text)return;
      if(on && mode==='dict'){
        let width=0;
        const blank=()=>{
          const span=document.createElement('span');span.className='blank';
          span.style.width=Math.max(2.5,width)+'em';line.append(span);width=0;
        };
        for(const c of clusters(text)){width+=/^[ -~]$/.test(c) ? .78 : 1.45;if(width>=8)blank()}
        if(width)blank();
      } else line.insertAdjacentHTML('beforeend',answer(text,on));
    });
  }
  return nodes;
}

const layoutKey='folio:paper:v1';
const prefs=readJSON(localStorage,layoutKey,{});
const ink=$('print-color');
ink.value=prefs.ink==='mono'?'mono':'color';
pagesWrap.dataset.ink=ink.value;
ink.onchange=()=>{
  pagesWrap.dataset.ink=prefs.ink=ink.value;
  try{localStorage.setItem(layoutKey,JSON.stringify(prefs))}catch{notify('打印偏好未保存')}
};
const size=$('print-size'), leading=$('print-leading');
size.value=prefs.fs||12; leading.value=prefs.lh||1.75;
let warned=+size.value<12,layoutFrame=0;
for(const control of [size,leading,$('underline-targets'),$('shuffle-items')]){
  if(control.type==='checkbox') control.checked=!!prefs[control.id];
  control.addEventListener('input',()=>{
    if(control===size && +size.value<12 && !warned){
      warned=true;
      $('size-warning').showModal();
    }
    Object.assign(prefs,{fs:+size.value,lh:+leading.value,[control.id]:control.checked});
    try{localStorage.setItem(layoutKey,JSON.stringify(prefs))}catch{notify('排版偏好保存失败')}
    if(control.type==='range'){cancelAnimationFrame(layoutFrame);layoutFrame=requestAnimationFrame(run)}
  });
}

function applyVars(fs, lh, gap) {
  // 设在容器上，后面接出来的页一起继承
  pagesWrap.style.setProperty('--fs', fs + 'pt');
  pagesWrap.style.setProperty('--fs2', (Math.round((fs - 1) * 10) / 10) + 'pt');
  pagesWrap.style.setProperty('--lh', String(lh));
  pagesWrap.style.setProperty('--ent-gap', gap + 'pt');
}

function resetPages() {
  for (const p of [...pagesWrap.querySelectorAll('.page')].slice(1)) p.remove();
  colL.replaceChildren();
  colR.replaceChildren();
}

function newPage() {
  const pg = page.cloneNode(false);
  for(const child of page.children){
    if(child===ruler || child.classList.contains('head'))continue;
    if(child!==cols)pg.append(child.cloneNode(true));
    else {const grid=cols.cloneNode(false);grid.append(colL.cloneNode(false),colR.cloneNode(false));pg.append(grid)}
  }
  pg.removeAttribute('id');
  for (const el of pg.querySelectorAll('[id]')) el.removeAttribute('id');
  const r = pg.querySelector('.col-ruler');
  if (r) r.remove();
  for (const c of pg.querySelectorAll('.cols > .col')) c.replaceChildren();
  pagesWrap.appendChild(pg);
  return pg;
}

// 一页放不下时按顺序往栏里装，装满一栏换下一栏，两栏算一页
function flow(nodes,cap,nextCap) {
  let hs=nodes.map(heightOf);
  if(hs.some(h=>h>cap)) {
    // 普通条目整块换栏。超长段落按实际行盒截取，保留内联标签和空位。
    nodes=nodes.flatMap((node,i)=>hs[i]>cap?splitTall(node,cap):node);
    ruler.replaceChildren(...nodes);
    hs=nodes.map(heightOf);
  }
  const columns=[[]];
  let used=0;
  for(let i=0;i<nodes.length;i++){
    const need=hs[i]+(nodes[i].classList.contains('sec')?(hs[i+1]||0):0);
    if(used && used+need>(columns.length<=2?cap:nextCap)){columns.push([]);used=0}
    columns.at(-1).push(nodes[i]);
    used+=hs[i];
  }
  // 一页内容平均分栏，两侧均需通过实际高度校验。
  if(columns.length<=2){
    const total=hs.reduce((a,b)=>a+b,0);
    let left=0,best=Infinity,split=0;
    hs.forEach((h,i)=>{
      left+=h;
      if(!nodes[i].classList.contains('sec') && Math.max(left,total-left)<=cap && Math.abs(total-2*left)<best){
        best=Math.abs(total-2*left);split=i+1;
      }
    });
    if(split)return [nodes.slice(0,split),nodes.slice(split)];
  }
  return columns;
}

function splitTall(node,cap){
  // A single line (including a section label) must never become individual glyphs.
  if(node.getBoundingClientRect().height<=cap)return [node];
  const chunks=[];
  const lineHeight=parseFloat(getComputedStyle(node).lineHeight)||parseFloat(getComputedStyle(node).fontSize)*1.5;
  const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT);
  const part=document.createRange(),probe=document.createRange();
  part.selectNodeContents(node);
  let top=node.getBoundingClientRect().top;
  const push=()=>{const copy=node.cloneNode(false);copy.append(part.cloneContents());chunks.push(copy)};
  const visit=()=>{
    const r=probe.getBoundingClientRect();
    if(!r.height || r.bottom-top<=cap-lineHeight*1.5)return;
    part.setEnd(probe.startContainer,probe.startOffset);push();
    part.setStart(probe.startContainer,probe.startOffset);top=r.top;
  };
  for(let n=walker.nextNode();n;n=walker.nextNode()){
    if(n.nodeType===3){
      let j=0;
      for(const c of clusters(n.data)){probe.setStart(n,j);j+=c.length;probe.setEnd(n,j);visit()}
    }else if(!n.childNodes.length){probe.selectNode(n);visit()}
  }
  part.setEnd(node,node.childNodes.length);push();
  return chunks;
}

function renderPages(columns) {
  const count = Math.max(1, Math.ceil(columns.length / 2));
  for (const p of [...pagesWrap.querySelectorAll('.page')].slice(1)) p.remove();
  colL.replaceChildren();
  colR.replaceChildren();
  for (let i = 0; i < count; i++) {
    const pg = i === 0 ? page : newPage();
    const cs = pg.querySelectorAll('.cols > .col');
    if (columns[i * 2]) cs[0].replaceChildren(...columns[i * 2]);
    if (columns[i * 2 + 1]) cs[1].replaceChildren(...columns[i * 2 + 1]);
    footer(pg.querySelector('.foot'), $('title').textContent, i + 1, count);
  }
  return count;
}

// 用离屏画布量字宽，避免每读一个词都改写 DOM 并强迫整页重排。
const measure = document.createElement('canvas').getContext('2d');
function textWidth(el, text) {
  const cs = getComputedStyle(el);
  measure.font = cs.font || cs.fontSize + ' ' + cs.fontFamily;
  return measure.measureText(text).width;
}

// 只有短语需要测量是否上下排列。单词和义项始终从同一行开始。
function decidePhraseWrap(nodes, colW) {
  const mid = colW / 2;
  const changes = [];
  for (const n of nodes) {
    if (!n.classList.contains('ent') || n.hasAttribute('data-key')) continue;
    const wEl = n.querySelector('.w');
    const wtEl = n.querySelector('.wt') || wEl;
    const gEl = n.querySelector('.g');
    if (!wEl || !gEl) continue;
    const indent = parseFloat(getComputedStyle(wEl).paddingLeft) || 0;
    const isBlank = wtEl.classList.contains('blank');
    // 短语局部留空的下划线没有文本，测量时需单独加回宽度。
    const blanks = [...wtEl.querySelectorAll('.blank')];
    const blankWidth = blanks.reduce((sum, el) => sum + el.getBoundingClientRect().width, 0);
    const wordW = (isBlank ? wtEl.getBoundingClientRect().width : textWidth(wtEl, wtEl.textContent) + blankWidth) + indent;
    const gtEl = gEl.querySelector('.gt') || gEl;
    const glossW = textWidth(gtEl, gtEl.textContent);
    const wrap = wordW > mid - 1.5 || glossW > colW - mid - 2;
    if (wrap !== Boolean(n.dataset.wrap)) changes.push([n, wrap]);
  }
  for (const [n, wrap] of changes) {
    if (wrap) n.dataset.wrap = '1'; else delete n.dataset.wrap;
  }
}

function heightOf(n) {
  const cs = getComputedStyle(n);
  return n.getBoundingClientRect().height + (parseFloat(cs.marginBottom) || 0);
}

let printing = false;

const preview = pagesWrap.parentElement;
const viewport = preview.parentElement;
const compact = matchMedia('(width < 684px)');
function fitPreview() {
  if (printing || compact.matches) return;
  const scale = viewport.clientWidth / parseFloat(getComputedStyle(pagesWrap).width);
  preview.style.setProperty('--preview-scale', scale);
  preview.style.setProperty('--preview-height', Math.ceil(pagesWrap.offsetHeight * scale) + 'px');
}

let needsLayout=false;
let savedSheet=sessionStorage.getItem('sheet-v1');
let wordFilter;
function persist(w){
  curate(w);
  try{
    savedSheet=JSON.stringify(sheet);
    sessionStorage.setItem('sheet-v1',savedSheet);
    const exam=readJSON(sessionStorage,'exam-v1');
    if(exam && exam.usageId===sheet.usageId && exam.historyId===sheet.historyId){
      const item=exam.words.find(x=>x.uid===w.uid);
      if(item){
        for(const key of ['knowledge','versions','pos','abbr','contextSource','contextPending','occurrenceSenses','curated'])item[key]=w[key];
        item.senses=w.knowledge.map((r,i)=>({t:r.definition,senseId:r.senseId,on:w.on[i]}));
        if(marks)exam.marks=Object.fromEntries([...marks].map(k=>[k,true]));
        exam.knowledgeRevision=Date.now();
        item.selectionWord=w.selectionWord;
        sessionStorage.setItem('exam-v1',JSON.stringify(exam));
      }
    }
    if(sheet.historyId)saveHistory({id:sheet.historyId,title:sheet.printTitle,payload:sheet});
    updateLight(sheet.words);
  }catch{notify('词义修改未能完整保存，请检查存储空间')}
}
function listWords(){
  $('sheet-words').replaceChildren(...sheet.words.filter(w=>!wordFilter.active()||w.knowledge.some(wordFilter.test)).map(w=>{
    const button=document.createElement('button');
    button.className='manage-word';button.textContent=w.base;
    button.onclick=()=>manage(w,rows=>{
      w.selectionWord??=structuredClone(w);
      const previous=structuredClone(w.knowledge);
      const before={knowledge:previous,items:w.items,pos:w.pos,abbr:w.abbr};
      const indexes=rows.map(r=>previous.findIndex(v=>r.senseId===v.senseId));
      if(marks){
        const checked=indexes.map(i=>marks.has(w.uid+':s'+i));
        previous.forEach((_,i)=>marks.delete(w.uid+':s'+i));
        checked.forEach((on,i)=>{if(on)marks.add(w.uid+':s'+i)});
        sheet.marks=[...marks];
      }
      w.on=indexes.map(i=>i<0||w.on?.[i]!==false);
      if(!w.on.some(Boolean))w.on[0]=true;
      w.items=rows.map(s=>s.definition);w.knowledge=rows;
      w.pos=rows[0].pos;w.abbr=w.pos+'.';
      const versions=w.versions??={},slot=String(w.gi??'related');
      versions[slot]=pushVersion(versions[slot],before,{knowledge:rows,items:w.items,pos:w.pos,abbr:w.abbr},'manual');
      persist(w);wordFilter.refresh();listWords();run();
    });
    return button;
  }));
}
if(sheet?.words){
  sheet.words.forEach(hydrate);
  wordFilter=filters($('sheet-filter'),sheet.words,()=>{listWords();run()});
  listWords();
}
view.stale=()=>sessionStorage.getItem('sheet-v1')!==savedSheet;
view.leave=()=>{savedSheet=sessionStorage.getItem('sheet-v1')};
view.modeChanged=()=>{
  const next=new URLSearchParams(location.search).get('mode')==='dict'?'dict':'recite';
  if(mode!==next){mode=next;applyMode();needsLayout=true}
  if(needsLayout)run();
};
view.resume=resized=>{updateLight(sheet?.words||[]);needsLayout ||= resized;view.modeChanged()};
function run() {
  if(!view.active){needsLayout=true;return}
  needsLayout=false;
  if (!sheet) return;
  // 所有排版测量均在等比缩放前完成。
  preview.style.removeProperty('--preview-scale');
  layout();
  paintWatermarks();
  fitPreview();
}

function layout() {
  pagesWrap.classList.toggle('show-targets', showTargets());
  const fs=+size.value,lh=+leading.value;
  $('fs-label').value=fs+' pt';$('lh-label').value=lh.toFixed(2);
  applyVars(fs,lh,2.4);
  const nodes = buildNodes();
  if (!nodes.length) {
    notify('清单为空，请回到选词台选择词句。');
    return;
  }
  footer($('foot'), $('title').textContent, 1, 1);

  // 手机竖屏：不做 A4 双栏求解，先按单栏阅读排；打印前会重排回 A4 双栏。
  if (!printing && compact.matches) {

    resetPages();
    const narrowW = colL.getBoundingClientRect().width || page.getBoundingClientRect().width || 320;
    colL.replaceChildren(...nodes);
    decidePhraseWrap(nodes, narrowW);
    colR.replaceChildren();

    $('fit').textContent = '单栏预览 · 字号 '+fs+'pt';
    if (mode === 'dict') setTimeout(runAlignPass, 0);
    return;
  }

  // A newly enabled stylesheet may not have laid out the grid yet in WebKit.
  // Never split text against an empty / one-line grid. Keep the old preview until ready.
  const cap=cols.getBoundingClientRect().height;
  const width=colL.getBoundingClientRect().width;
  if(cap<fs*lh*4 || width<=0 || ruler.offsetWidth===0){
    needsLayout=true;
    return;
  }
  ruler.replaceChildren(...nodes);
  decidePhraseWrap(nodes,width);
  const header=page.querySelector('.head');
  const pages=renderPages(flow(nodes,cap,cap+heightOf(header)));
  $('fit').textContent='字号 '+fs+'pt · 行距 '+lh.toFixed(2)+' · 共 '+pages+' 页';

  // 默写句的译文要对齐空位，排完版再补一轮
  if (mode === 'dict') setTimeout(runAlignPass, 0);
}

// 打印时强制按 A4 双栏排一次，避免把手机单栏直接印成一张长纸。
// 关键：先给 body 加 print-a4，让页面宽高在 run() 量之前就变成 210×297mm；
// 只靠 @media print 的话，JS 量到的仍是手机宽度，会提前拆成很多两三条的小页。
function beginPrint() {
  if(!view.active)return;
  if (!sheet || printing) return;
  printing = true;
  document.body.classList.add('print-a4');
  run();
}

function endPrint() {
  if (!sheet) return;
  printing = false;
  document.body.classList.remove('print-a4');
  run();
}

view.listen(window,'beforeprint', beginPrint);
view.listen(window,'afterprint', endPrint);

function head() {
  if(!view.active)return;
  const s = sheet || {};
  const words = (s.words || []).length;
  const phrases = (s.phrases || []).length;
  const sents = (s.sentences || []).length;
  $('count').textContent = words + ' 词 · ' + phrases + ' 短语 · ' + sents + ' 句';
  $('title').textContent = s.printTitle || s.defaultTitle || todayTitle();
  document.title = $('title').textContent; $('note-display').textContent=s.note||'';

}

// 纸面上的「+2 / −」：点一下展开全部义项，重新排版一次
pagesWrap.addEventListener('click', (e) => {
  const btn = e.target.closest('.more');
  if (btn) {
    const k = btn.dataset.key;
    if (!k) return;
    if (openSenses.has(k)) openSenses.delete(k); else openSenses.add(k);
    run();
    return;
  }
  // 默写模式：点词条/短语换「中写英 / 英写中」
  const ent = e.target.closest('.ent.flip');
  if (!ent || marks) return;
  const key = ent.dataset.phrase ? 'p:' + ent.dataset.phrase : ent.dataset.key;
  if (!key) return;
  const cur = dirFlip.get(key) || ent.dataset.dir || 'e2c';
  dirFlip.set(key, cur === 'c2e' ? 'e2c' : 'c2e');
  run();
});

$('underline-targets').onchange = run;
$('shuffle-items').onchange = () => {
  order.clear();
  $('reshuffle').hidden = !shuffled();
  run();
};
$('reshuffle').onclick = () => {
  for (const [name, list] of order) order.set(name, shuffledOrder(list.length, list));
  run();
};

function applyMode() {
  $('recite-option').hidden = mode !== 'recite';
  $('dict-option').hidden = mode !== 'dict';
  $('reshuffle').hidden = !shuffled();
  for (const b of document.querySelectorAll('#seg button')) {
    b.classList.toggle('on', b.dataset.mode === mode);
  }
  head();
}

document.getElementById('seg').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-mode]');
  if (!b) return;
  mode = b.dataset.mode;
  const u = new URL(location.href);
  if (mode === 'dict') u.searchParams.set('mode', 'dict'); else u.searchParams.delete('mode');
  history.replaceState(null, '', u);
  applyMode();
  run();
});

// 已在考查页确定的留空不会再按词性变化。
if (sheet?.mergedExam) $('blank-func').closest('label').style.display = 'none';
document.getElementById('blank-func').addEventListener('change', (e) => {
  blankFunc = e.target.checked;
  if (mode === 'dict') run();
});

$('btn-print').addEventListener('click', () => {
  // 手机端浏览器不一定派发 beforeprint：手动进入 A4 双栏，再拉起打印。
  beginPrint();
  window.print();
});

// 登记这一步；左上角导航就按它标当前页
visit('sheet');
mountPageNav({ active: 'sheet' });
mountActionDock(document.querySelector('.act-dock'), view.signal);

if (!sheet) {
  head();
  notify('请回到选词台，选好词句后生成清单。');
} else {
  mountWatermark($);
  mountSettings(sheet, () => {
    head();
    cancelAnimationFrame(layoutFrame);
    layoutFrame=requestAnimationFrame(run);
  },view.signal);
  applyMode();
  run();
  // 缺释义/译文/句法的，后台补一次，补完重排
  fillMissing().then((changed) => { if (changed) run(); });
  if(typeof ResizeObserver!=='undefined'){
    const observer=new ResizeObserver(()=>{
      if(view.active && needsLayout && !printing && cols.clientHeight>0)run();
    });
    observer.observe(cols);
    observer.observe(ruler);
    view.signal.addEventListener('abort',()=>observer.disconnect());
  }
  if(document.fonts)view.listen(document.fonts,'loadingdone', run);
  let frame, wasCompact = compact.matches;
  view.listen(window,'resize', () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (printing || !view.active) return;
      if (compact.matches || wasCompact) run();
      else fitPreview();
      wasCompact = compact.matches;
    });
  });
}
}
