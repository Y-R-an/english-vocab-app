import { segmentMarks } from '/src/ai.js';
import { tokenizeSentence } from '/src/tokenizer.js';
import { pickSentenceBlanks } from '/src/blanks.js';
import { callAi, isByok } from './ai-config.js';
import { $, esc, readJSON } from './lib/store.js';
import { visit } from './flow.js';
import { mountHistoryDrawer } from './history-drawer.js';
import { mountPageNav } from './pagenav.js';
import { mountActionDock } from './action-dock.js';

mountHistoryDrawer({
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
const warn = $('warn');

const REL_LABEL = { s: '近义', f: '同族', a: '反义', r: '相关' };
const PC_GROUP = { n: 'n', v: 'v', adj: 'adj', adv: 'adv', pron: 'pron', det: 'other', prep: 'other', conj: 'other', num: 'other', aux: 'other', modal: 'other', rel: 'other' };
const SENSES = 2;                  // 默认只印两条义项
const openSenses = new Set();      // 这一份清单里点了「+N」的词
// 词频符号：0–3 是当前词频来源的四等分，* 是来源词表里没出现。挂在词名右上角，跟选词台一致。
// 来源写在清单的 freq 字段里（选词台带过来），图例得跟着来源走，不然「真题词频」会解释错。
const BAND_MARK = { base: '0', low: '1', mid: '2', high: '3', out: '*' };
const BAND_LEGEND = {
  gaokao: '真题词频 0 Level 0 · 1 Level 1 · 2 Level 2 · 3 Level 3 · * Level 4',
  general: '通用词频 0 Level 0 · 1 Level 1 · 2 Level 2 · 3 Level 3 · * Level 4',
};
const bandLegend = (freq) => BAND_LEGEND[freq] || BAND_LEGEND.gaokao;
const bandMark = (w) => (w.band && BAND_MARK[w.band]
  ? '<sup class="bm" data-band="' + w.band + '">' + BAND_MARK[w.band] + '</sup>'
  : '');

// 背诵 / 默写；默写里每条词、每个短语都能点一下换方向
let mode = new URLSearchParams(location.search).get('mode') === 'dict' ? 'dict' : 'recite';
let blankFunc = true;              // 句子里的介词、代词、关系词也挖空
const dirFlip = new Map();         // key: base 或 'p:' + 短语 → 'c2e' | 'e2c'

const dirOf = (w) => dirFlip.get(w.base) || (w.dir === 'c2e' ? 'c2e' : 'e2c');

// 空位宽度的口径：手写字比印刷字宽，英文按每字母 0.75em、中文按每字 1.6em 给，
// 再夹在一个能看的区间里——太窄写不下，太宽会把词条挤成两行。
const em = (v, lo, hi) => Math.max(lo, Math.min(hi, v)).toFixed(1) + 'em';
const blankEl = (len, title) => '<span class="blank" style="width:' + em(len * 0.75, 2.8, 16) + '" title="' + esc(title) + '"></span>';
const blankWord = (word) => '<span class="blank" style="width:' + em(word.length * 0.85, 4, 17) + '" title="' + esc(word) + '"></span>';
const blankZh = (text) => '<span class="blank" style="width:' + em(String(text || '').length * 1.5, 6, 13) + '" title="' + esc(text) + '"></span>';
// 整条词一起考时用一条长横线：宽度别跟字数线性长，不然半栏放不下会折到下一行
const blankZhJoin = (text) => '<span class="blank" style="width:' + em(String(text || '').length * 1.0, 7, 9.5) + '" title="' + esc(text) + '"></span>';
const pcOf = (p) => PC_GROUP[p] || 'x';

const sheet = readJSON(sessionStorage, 'sheet-v1', null);
// 考查编辑器勾过的位置：'w0:en' | 'w0:s1' | 'p2:zh' | 's3'。有它就是「按勾选挖空」，没有就退回按问法自动决定。
const marks = sheet && Array.isArray(sheet.marks) && sheet.marks.length ? new Set(sheet.marks) : null;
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
  return out.size ? out : null;
};

function tokensOf(s) {
  try { return tokenizeSentence(s.text, 0, s.text.length); } catch { return []; }
}

// 一句话最终怎么挖：整句进不进清单、哪几个词留空、留空的是哪几个词
function sentencePlan(s) {
  const toks = tokensOf(s);
  const wm = sentWordMarks(s.uid);
  const included = !marks || marks.has(s.uid || '');
  // 没有逐词勾选时用默认口径：最多 4 个清单词（难的优先）+ 3 个介词/代词/关系词
  const fallback = included && !wm ? pickSentenceBlanks(toks, { bandOf: bandOfBase, wantFunc: blankFunc }) : null;
  const blanks = [];
  const items = toks.map((t, gi) => {
    if (t.kind !== 'word') return { t, gi, blank: false };
    const blank = included && (wm ? wm.has(gi) : fallback.has(gi));
    if (blank) blanks.push(String(t.text));
    return { t, gi, blank };
  });
  return { included, items, blanks };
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
    const j = await callAi({ task: 'align', sentence: s.text, blanks: plan.blanks });
    if (!j.ok || !j.data || !j.data.zh || !Array.isArray(j.data.spans)) { alFail.add(key); return false; }
    AL.set(key, { zh: j.data.zh, spans: j.data.spans });
    return true;
  } catch {
    alFail.add(key);
    return false;
  } finally {
    alPending.delete(key);
  }
}

async function runAlignPass() {
  if (aligning || mode !== 'dict' || !sheet) return;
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
  if (!isByok()) {
    try {
      const st = await (await fetch('/api/ai/status')).json();
      if (!st || !st.configured) return false;
    } catch { return false; }
  }
  const post = async (body) => callAi(body);
  const jobs = [];
  for (const w of sheet.words || []) {
    if (!w.base || (w.items || []).some((t) => String(t).trim())) continue;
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
  for (const p of sheet.phrases || []) {
    if (!p.text || (p.zh || '').trim()) continue;
    jobs.push((async () => {
      const j = await post({ task: 'gloss', items: [{ w: p.text, ctx: '' }] });
      const it = (j.items || []).find((x) => x && String(x.w).toLowerCase() === p.text.toLowerCase());
      if (!it || !it.zh) return false;
      p.zh = it.zh;
      p.ai = true;
      return true;
    })());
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
  try { sessionStorage.setItem('sheet-v1', JSON.stringify(sheet)); } catch { /* 存不下就算了 */ }
  return true;
}

function secEl(title, n) {
  const d = document.createElement('div');
  d.className = 'sec';
  d.innerHTML = esc(title) + (n ? '<span class="n">' + n + '</span>' : '');
  return d;
}

function wordEl(w) {
  const el = document.createElement('div');
  el.className = 'ent';
  el.dataset.depth = String(w.depth || 0);
  el.dataset.key = w.base;
  const dict = mode === 'dict';
  const uid = w.uid || '';
  const all = w.items || [];
  // 考查编辑器会带 on 数组：勾进清单的义项才印，默认前两条
  const on = Array.isArray(w.on) && w.on.length === all.length ? w.on : null;
  // 勾选模式：一条词里只有被勾的组才挖空；整条都没勾的词按原样印出来
  const enBox = marks ? marks.has(uid + ':en') : false;
  const senseBox = marks ? all.map((_, i) => marks.has(uid + ':s' + i)) : null;
  const anyBox = marks ? enBox || (senseBox ? senseBox.some(Boolean) : false) : false;
  const open = !on && openSenses.has(w.base);
  const sel = all.map((_, i) => (on ? on[i] !== false : (open || i < SENSES)));
  const idx = all.map((_, i) => i).filter((i) => sel[i]);
  const zhList = idx.map((i) => all[i]);
  const zh = zhList.length ? zhList.join('；') : '待补释义';
  const pos = w.abbr ? '<b class="p pc-' + pcOf(w.pos) + '">' + esc(w.abbr) + '</b>' : '';
  const more = on || all.length <= SENSES
    ? ''
    : '<button class="more" data-key="' + esc(w.base) + '" title="' + (open ? '收起，只留两条' : '展开全部 ' + all.length + ' 条释义') + '">' +
      (open ? '−' : '+' + (all.length - SENSES)) + '</button>';
  const via = w.via && w.depth
    ? '<span class="via">' + esc(REL_LABEL[w.via.rel] || '延伸') + ' · 由 <b>' + esc(w.via.from) + '</b></span>'
    : '';
  const dir = dirOf(w);
  // 词名带词频符号；被挖空的词位不挂符号，免得泄题
  const wtText = esc(w.base) + bandMark(w);
  let left = '<span class="wt">' + wtText + '</span>';
  let right = '<span class="gt">' + pos + esc(zh) + '</span>' + more;
  if (dict && marks) {
    if (anyBox) {
      if (enBox) left = '<span class="wt blank" style="width:' + em(w.base.length * 0.85, 4, 17) + '" title="' + esc(w.base) + '"></span>';
      if (!zhList.length) {
        right = '<span class="gt">' + pos + '待补释义</span>';
      } else if (idx.every((i) => senseBox[i])) {
        // 整条词的义项都考：合成一个空位，别写成「___；___；___」把行撑断
        right = '<span class="gt">' + pos + blankZhJoin(zhList.join('；')) + '</span>';
      } else {
        const terms = idx.map((i) => (senseBox[i] ? blankZh(all[i]) : esc(all[i])));
        right = '<span class="gt">' + pos + terms.join('；') + '</span>';
      }
      el.dataset.nowrap = '1';
    }
  } else if (dict && dir === 'c2e') {
    // 给中文写英文：词位留空，宽度按字母数（符号也不印）
    left = '<span class="wt blank" style="width:' + em(w.base.length * 0.85, 4, 17) + '" title="' + esc(w.base) + '"></span>';
    right = '<span class="gt">' + pos + esc(zh) + '</span>';
  } else if (dict) {
    // 给英文写中文：词位留着（带符号），释义留空
    left = '<span class="wt">' + wtText + '</span>';
    right = '<span class="gt">' + pos + blankZh(zhList.join('；')) + '</span>';
    el.dataset.nowrap = '1';
  }
  el.innerHTML = '<div class="line"><span class="w">' + left + via + '</span>' +
    '<span class="g">' + right + '</span></div>';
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
  let left = '<span class="wt">' + esc(p.text) + '</span>';
  let right = '<span class="gt">' + esc(p.zh || '待补释义') + '</span>';
  if (dict && marks) {
    if (marks.has(uid + ':en')) {
      left = '<span class="wt blank" style="width:' + em(p.text.length * 0.7, 6, 18) + '" title="' + esc(p.text) + '"></span>';
    } else if (marks.has(uid + ':zh')) {
      right = '<span class="gt">' + blankZh(p.zh || '') + '</span>';
    }
    el.dataset.phrase = p.text;
  } else if (dict) {
    const flipped = dirFlip.get('p:' + p.text);
    const dir = flipped || (p.zh ? 'c2e' : 'e2c');
    if (dir === 'c2e') {
      left = '<span class="wt blank" style="width:' + em(p.text.length * 0.7, 6, 18) + '" title="' + esc(p.text) + '"></span>';
    } else {
      right = '<span class="gt">' + blankZh(p.zh || '') + '</span>';
    }
    el.classList.add('flip');
    el.dataset.dir = dir;
    el.dataset.phrase = p.text;
    el.title = '点一下换方向';
  }
  el.innerHTML = '<div class="line"><span class="w">' + left + '</span><span class="g">' + right + '</span></div>';
  return el;
}

// 默写版句子：按勾选把词挖空（给原形提示），并附整句译文；译文里对应处画下划线（AI 对齐）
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
      const hint = t.text.toLowerCase() !== (t.base || '') ? '<i class="hint">(' + esc(t.base) + ')</i>' : '';
      out += blankEl(t.text.length, t.text) + hint;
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
  let body = esc(s.text);
  const g = s.grammar;
  if (g && ((g.clauses || []).length || (g.points || []).length)) {
    body = segmentMarks(s.text, g).map((seg) => {
      if (!seg.cls) return esc(seg.text);
      return '<span class="' + seg.cls + '">' + esc(seg.text) + '</span>';
    }).join('');
  }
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
  const words = orderWords(sheet.words || []);
  if (words.length) {
    nodes.push(secEl('Words', words.length));
    for (const w of words) nodes.push(wordEl(w));
  }
  const phrases = sheet.phrases || [];
  if (phrases.length) {
    nodes.push(secEl('Phrases', phrases.length));
    for (const p of phrases) nodes.push(phraseEl(p));
  }
  const sents = sheet.sentences || [];
  if (sents.length) {
    nodes.push(secEl('Sentences', sents.length));
    for (const s of sents) nodes.push(sentenceEl(s));
  }
  return nodes;
}

const FS = [10.5, 10, 9.5, 9, 8.5];
const LH = [1.6, 1.52, 1.44, 1.36, 1.3];
// 词条之间的空隙也算排版余量：先收行距、再收词距、最后才动字号
const GAP = [2.1, 1.6, 1.2];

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
  const pg = page.cloneNode(true);
  pg.removeAttribute('id');
  for (const el of pg.querySelectorAll('[id]')) el.removeAttribute('id');
  const r = pg.querySelector('.col-ruler');
  if (r) r.remove();
  for (const c of pg.querySelectorAll('.cols > .col')) c.replaceChildren();
  const sub = pg.querySelector('.head .sub');
  if (sub) sub.insertAdjacentHTML('beforeend', '<span>续</span>');
  pagesWrap.appendChild(pg);
  return pg;
}

// 一页放不下时按顺序往栏里装，装满一栏换下一栏，两栏算一页
function flow(nodes) {
  const cap = cols.clientHeight;
  const hs = nodes.map(heightOf);
  const columns = [[]];
  let used = 0;
  for (let i = 0; i < nodes.length; i++) {
    let col = columns[columns.length - 1];
    if (col.length && used + hs[i] > cap) {
      // 分区标题别孤零零留在栏底
      if (col[col.length - 1].classList.contains('sec')) {
        const moved = col.pop();
        columns.push([moved]);
        used = heightOf(moved);
      } else {
        columns.push([]);
        used = 0;
      }
      col = columns[columns.length - 1];
    }
    col.push(nodes[i]);
    used += hs[i];
  }
  return columns;
}

function renderPages(columns) {
  const total = columns.reduce((a, c) => a + c.length, 0);
  const count = Math.max(1, Math.ceil(columns.length / 2));
  for (const p of [...pagesWrap.querySelectorAll('.page')].slice(1)) p.remove();
  colL.replaceChildren();
  colR.replaceChildren();
  const title = mode === 'dict' ? '词汇与句型默写清单' : '词汇与句型背诵清单';
  for (let i = 0; i < count; i++) {
    const pg = i === 0 ? page : newPage();
    const cs = pg.querySelectorAll('.cols > .col');
    if (columns[i * 2]) cs[0].replaceChildren(...columns[i * 2]);
    if (columns[i * 2 + 1]) cs[1].replaceChildren(...columns[i * 2 + 1]);
    const foot = pg.querySelector('.foot');
    if (foot) {
      foot.innerHTML = '<span>' + title + '</span>' +
        (count > 1 ? '<span>第 ' + (i + 1) + ' / ' + count + ' 页</span>' : '') +
        '<span>' + total + ' 条</span>';
    }
  }
  return count;
}

const meas = document.createElement('span');
meas.style.cssText = 'position:absolute;left:0;top:0;white-space:nowrap;visibility:hidden;';
ruler.appendChild(meas);

function textWidth(el, text) {
  const cs = getComputedStyle(el);
  meas.style.font = cs.font;
  meas.textContent = text;
  return meas.offsetWidth;
}

// 词不过中线、词性+释义也不过半栏，才放同一行；否则释义另起一行、仍从中线起
function decideWrap(nodes, colW) {
  const mid = colW / 2;
  for (const n of nodes) {
    if (!n.classList.contains('ent')) continue;
    const wEl = n.querySelector('.w');
    const wtEl = n.querySelector('.wt') || wEl;
    const gEl = n.querySelector('.g');
    if (!wEl || !gEl || n.dataset.nowrap) continue;
    const indent = parseFloat(getComputedStyle(wEl).paddingLeft) || 0;
    const isBlank = wtEl.classList.contains('blank');
    const wordW = (isBlank ? wtEl.getBoundingClientRect().width : textWidth(wtEl, wtEl.textContent)) + indent;
    const gtEl = gEl.querySelector('.gt') || gEl;
    const glossW = textWidth(gtEl, gtEl.textContent);
    const wrap = wordW > mid - 1.5 || glossW > colW - mid - 2;
    if (wrap) n.dataset.wrap = '1'; else delete n.dataset.wrap;
  }
}

function heightOf(n) {
  const cs = getComputedStyle(n);
  return n.getBoundingClientRect().height + (parseFloat(cs.marginBottom) || 0);
}

function distribute(nodes) {
  const hs = nodes.map(heightOf);
  const total = hs.reduce((a, b) => a + b, 0);
  let acc = 0;
  let split = nodes.length;
  for (let i = 0; i < nodes.length; i++) {
    acc += hs[i];
    if (acc >= total / 2) { split = i + 1; break; }
  }
  // 分区标题别孤零零留在上一栏的最后一行
  while (split < nodes.length && nodes[split - 1].classList.contains('sec')) split++;
  colL.replaceChildren(...nodes.slice(0, split));
  colR.replaceChildren(...nodes.slice(split));
}

let printing = false;

function run() {
  if (!sheet) return;
  const nodes = buildNodes();
  if (!nodes.length) {
    warn.hidden = false;
    warn.textContent = '这份清单是空的：回到选词台先选中一些词或句子。';
    return;
  }
  resetPages();

  // 手机竖屏：不做 A4 双栏求解，先按单栏阅读排；打印前会重排回 A4 双栏。
  if (!printing && window.matchMedia('(max-width: 760px)').matches) {
    applyVars(10.5, 1.6, 2.1);
    const narrowW = colL.getBoundingClientRect().width || page.getBoundingClientRect().width || 320;
    ruler.replaceChildren(meas, ...nodes);
    decideWrap(nodes, narrowW);
    colL.replaceChildren(...nodes);
    colR.replaceChildren();
    warn.hidden = true;
    $('fit').textContent = '手机单栏预览 · 字号 10.5pt';
    if (mode === 'dict') setTimeout(runAlignPass, 0);
    return;
  }

  const avail = cols.clientHeight;
  const colW = colL.getBoundingClientRect().width || ruler.getBoundingClientRect().width;
  let chosen = null;

  for (const fs of FS) {
    for (const lh of LH) {
      for (const gap of GAP) {
        applyVars(fs, lh, gap);
        ruler.replaceChildren(meas, ...nodes);
        decideWrap(nodes, colW);
        distribute(nodes);
        const used = Math.max(colL.scrollHeight, colR.scrollHeight);
        if (used <= avail) { chosen = { fs, lh, gap, used }; break; }
      }
      if (chosen) break;
    }
    if (chosen) break;
  }

  let pages = 1;
  let used = 0;
  if (!chosen) {
    // 压到最小还放不下：自动接页，但提示可以拆开
    const fs = FS[FS.length - 1];
    const lh = LH[LH.length - 1];
    const gap = GAP[GAP.length - 1];
    applyVars(fs, lh, gap);
    ruler.replaceChildren(meas, ...nodes);
    decideWrap(nodes, colW);
    const columns = flow(nodes);
    pages = renderPages(columns);
    used = avail;
    warn.hidden = false;
    warn.innerHTML = '一页放不下，已按最小字号（8.5pt / 行距 1.3）自动排成 <b>' + pages +
      ' 页</b>。若能接受，直接打印即可；想压回一页，建议按词或句拆成两张清单。';
  } else {
    used = Math.max(colL.scrollHeight, colR.scrollHeight);
    warn.hidden = true;
  }

  $('fit').textContent = '字号 ' + (chosen ? chosen.fs : 8.5) + 'pt · 行距 ' + (chosen ? chosen.lh : 1.3) +
    ' · 词距 ' + (chosen ? chosen.gap : 1.2) + 'pt' +
    (pages > 1 ? ' · 共 ' + pages + ' 页' : ' · 占版面 ' + Math.round((used / avail) * 100) + '%');

  // 默写句的译文要对齐空位，排完版再补一轮
  if (mode === 'dict') setTimeout(runAlignPass, 0);
}

// 打印时强制按 A4 双栏排一次，避免把手机单栏直接印成一张长纸。
// 关键：先给 body 加 print-a4，让页面宽高在 run() 量之前就变成 210×297mm；
// 只靠 @media print 的话，JS 量到的仍是手机宽度，会提前拆成很多两三条的小页。
function beginPrint() {
  if (!sheet) return;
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

window.addEventListener('beforeprint', beginPrint);
window.addEventListener('afterprint', endPrint);

function head() {
  const s = sheet || {};
  const words = (s.words || []).length;
  const phrases = (s.phrases || []).length;
  const sents = (s.sentences || []).length;
  $('count').textContent = words + ' 词 · ' + phrases + ' 短语 · ' + sents + ' 句';
  const src = String(s.source || '').replace(/\s+/g, ' ').trim();
  const hasBand = (s.words || []).some((w) => w.band);
  $('subhead').innerHTML = '<span>' + (words + phrases + sents) + ' 条</span>' +
    (src ? '<span>源文 ' + src.length + ' 字符</span>' : '') +
    '<span>' + new Date(s.createdAt || Date.now()).toLocaleDateString('zh-CN') + '</span>' +
    (hasBand ? '<span class="legend">' + bandLegend(s.freq) + '</span>' : '');
  $('title').textContent = mode === 'dict' ? '词汇与句型默写清单' : '词汇与句型背诵清单';
  $('foot').innerHTML = '<span>' + (mode === 'dict' ? '词汇与句型默写清单' : '词汇与句型背诵清单') + '</span><span>' + (words + phrases + sents) + ' 条</span>';
}

// 纸面上的「+2 / −」：点一下展开全部义项，重新排版一次
page.addEventListener('click', (e) => {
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

function applyMode() {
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
mountActionDock();

if (!sheet) {
  head();
  warn.hidden = false;
  warn.innerHTML = '没有拿到清单数据。回到 <a href="/public/select.html">选词台</a> 选好词句，再点「生成清单」。';
} else {
  applyMode();
  run();
  // 缺释义/译文/句法的，后台补一次，补完重排
  fillMissing().then((changed) => { if (changed) run(); });
  // 字体加载完高度会变，重排一次
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => run());
  window.addEventListener('resize', () => { run(); });
}
