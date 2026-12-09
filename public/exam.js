// 考查编辑器：先按清单（PDF）的顺序排出一份内容，改完之后再勾选要考的部分。
// 这份内容与选词台互相独立：这里改的是副本，存 sessionStorage 的 exam-v1；
// 只有点「生成清单」时才把它写回 sheet-v1，交给 sheet.html 排版。
import { tokenizeSentence } from '/src/tokenizer.js';
import { pickSentenceBlanks } from '/src/blanks.js';
import { startTour, isTourActive } from './tour.js';

const $ = (id) => document.getElementById(id);
const EXAM_KEY = 'exam-v1';
const SHEET_KEY = 'sheet-v1';
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const PC = { n: 'n', v: 'v', adj: 'adj', adv: 'adv', pron: 'pron', det: 'other', prep: 'other', conj: 'other', num: 'other', aux: 'other', modal: 'other', rel: 'other', interj: 'other' };
const pcOf = (p) => PC[p] || 'x';
// 词频符号：0 基础、1 初级、2 中级、3 高级、* 考纲外，跟清单页同一套
const BAND_MARK = { base: '0', low: '1', mid: '2', high: '3', out: '*' };
const bandMark = (band, title) => (band && BAND_MARK[band]
  ? '<sup class="bm" data-band="' + band + '" title="' + esc(title || '词频符号 ' + BAND_MARK[band]) + '">' + BAND_MARK[band] + '</sup>'
  : '');

let exam = load();
let stage = 'edit';

// ---------- 数据 ----------
function blank() {
  return { v: 1, createdAt: new Date().toISOString(), source: '', dir: 'c2e', words: [], phrases: [], sentences: [], marks: {} };
}

function fromSheet(s) {
  const out = blank();
  out.createdAt = s.createdAt || out.createdAt;
  out.source = s.source || '';
  out.words = (s.words || []).map((w, i) => ({
    uid: 'w' + i,
    base: w.base || '',
    pos: w.pos || '',
    abbr: w.abbr || '',
    // 默认印前两条；选词台那边如果已经带了 on 标记就照它来
    senses: (w.items || []).map((x, i) => ({ t: String(x), on: Array.isArray(w.on) ? w.on[i] !== false : i < 2 })),
    ai: Boolean(w.ai),
    depth: w.depth || 0,
    via: w.via ? { rel: w.via.rel, from: w.via.from } : null,
    // 词频档跟着内容走，纸面上的 0/1/2/3/* 靠它
    band: w.band || null,
  }));
  out.words = sortWords(out.words);
  out.phrases = (s.phrases || []).map((p, i) => ({ uid: 'p' + i, text: p.text || '', zh: p.zh || '' }));
  out.sentences = (s.sentences || []).map((x, i) => ({ uid: 's' + i, text: x.text || '', zh: x.zh || '', grammar: x.grammar || null }));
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
  try {
    const o = JSON.parse(sessionStorage.getItem(EXAM_KEY) || 'null');
    if (o && Array.isArray(o.words)) return migrate(o);
  } catch { /* 读不出来就重建 */ }
  let s = null;
  try { s = JSON.parse(sessionStorage.getItem(SHEET_KEY) || 'null'); } catch { s = null; }
  return s ? fromSheet(s) : blank();
}

function save() {
  try { sessionStorage.setItem(EXAM_KEY, JSON.stringify(exam)); } catch { /* 存不下就算了 */ }
}

// ---------- AI 补全 ----------
// 进页面就把缺的补齐：没释义的词、没中文的短语、没分析/没译文的句子。
// 补完只重绘不影响正在输入——有焦点在纸上就等它离开再画。
const AI = { configured: null, busy: 0 };
let fillTimer = 0;
let pendingRender = false;

async function callAi(body) {
  const res = await fetch('/api/ai', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.ok) throw new Error(j.error || ('HTTP ' + res.status));
  return j;
}

async function aiCheck() {
  try {
    const res = await fetch('/api/ai/status');
    const j = await res.json();
    AI.configured = Boolean(j && j.configured);
  } catch { AI.configured = false; }
  paintAi();
}

function paintAi() {
  const el = $('ai-status');
  if (!el) return;
  el.textContent = AI.configured === false ? 'AI 未配置' : AI.busy > 0 ? 'AI 补全中…' : '';
}

function renderIfIdle() {
  const a = document.activeElement;
  if (a && a.closest && a.closest('.paper')) { pendingRender = true; return; }
  render();
}

document.addEventListener('focusout', () => {
  setTimeout(() => {
    const a = document.activeElement;
    if (pendingRender && !(a && a.closest && a.closest('.paper'))) { pendingRender = false; render(); }
  }, 0);
});

async function fillWord(w) {
  const key = w.base.trim().toLowerCase();
  if (!key) return false;
  const j = await callAi({ task: 'gloss', items: [{ w: key, ctx: '' }] });
  const it = (j.items || []).find((x) => x && String(x.w).toLowerCase() === key);
  if (!it || !it.zh) return false;
  if (w.senses.some((s) => s.t && s.t.trim())) return false;  // 等它的时候手输了，就别盖掉
  w.senses = String(it.zh).split(/[；;]/).map((t) => t.trim()).filter(Boolean)
    .map((t, i) => ({ t, on: i < 2 }));
  if (!w.abbr && it.pos) w.abbr = it.pos + '.';
  w.ai = true;
  return true;
}

async function fillPhrase(p) {
  const key = p.text.trim().toLowerCase();
  if (!key) return false;
  const j = await callAi({ task: 'gloss', items: [{ w: key, ctx: '' }] });
  const it = (j.items || []).find((x) => x && String(x.w).toLowerCase() === key);
  if (!it || !it.zh) return false;
  if (p.zh.trim()) return false;
  p.zh = it.zh;
  return true;
}

async function fillGrammar(s) {
  const j = await callAi({ task: 'grammar', sentence: s.text });
  if (!j.data) return false;
  s.grammar = j.data;
  return true;
}

async function fillTrans(s) {
  const j = await callAi({ task: 'translate', sentences: [s.text] });
  const it = (j.items || [])[0];
  if (!it || !it.zh) return false;
  if (s.zh.trim()) return false;
  s.zh = it.zh;
  return true;
}

function queueAiFill(delay = 500) {
  if (!AI.configured) return;
  clearTimeout(fillTimer);
  fillTimer = setTimeout(aiFill, delay);
}

async function aiFill() {
  if (!AI.configured) return;
  const todo = [];
  for (const w of exam.words) {
    if (w.base.trim() && !w.senses.some((s) => s.t && s.t.trim())) todo.push(() => fillWord(w));
  }
  for (const p of exam.phrases) if (p.text.trim() && !p.zh.trim()) todo.push(() => fillPhrase(p));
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
  // 补完才发现有义项、但已经进了勾选步骤：按默认问法补一遍勾选（只在这时一处都没勾的情况下）
  if (stage === 'mark' && !Object.keys(exam.marks).some((k) => exam.marks[k])) {
    applyDefault(exam.dir);
    save();
    renderIfIdle();
  }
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

// 一条内容里所有可以勾选的「组」：英文词/短语本身，以及每一个中文义项
function unitsOf(kind, item) {
  if (kind === 'w') {
    // 只有被勾进清单的义项才拿来考；下标仍用原位置，清单页要靠它对上
    return [{ key: item.uid + ':en', text: item.base, type: 'en', band: item.band }].concat(
      item.senses.map((s, i) => ({ s, i })).filter((x) => x.s.on)
        .map((x) => ({ key: item.uid + ':s' + x.i, text: x.s.t, type: 'zh' })));
  }
  if (kind === 'p') {
    return [{ key: item.uid + ':en', text: item.text, type: 'en' }]
      .concat(item.zh ? [{ key: item.uid + ':zh', text: item.zh, type: 'zh' }] : []);
  }
  return [{ key: item.uid, text: item.text, type: 'sent' }];
}

// 句子按词拆开：勾选态每个词都能单独点（留空 / 不留空），句子本身仍有一个「整句进不进清单」的开关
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

// 句子的默认留空：最多 4 个清单词（难的优先）+ 3 个介词/代词/关系词。
// 早先的口径是「清单里所有词都挖」，词选多了整句就被挖成筛子，这里收住上限。
function defaultSentenceMarks(s, marks) {
  marks[s.uid] = true;
  const picks = pickSentenceBlanks(tokensOf(s), { bandOf: bandOfBase, wantFunc: true });
  for (const i of picks) marks[s.uid + ':w' + i] = true;
}

// 句子里还没有任何逐词勾选时，先按默认口径铺一遍，再让用户增删
function seedSentenceMarks(s) {
  const has = Object.keys(exam.marks).some(function (k) { return k.indexOf(s.uid + ':w') === 0; });
  if (has) return;
  const picks = pickSentenceBlanks(tokensOf(s), { bandOf: bandOfBase, wantFunc: true });
  for (const i of picks) exam.marks[s.uid + ':w' + i] = true;
}

// 按问法套一遍默认勾选：中译英 = 主语在中文这边，所以勾英文；英译中反之。
// 句子默认算要考（挖空），不想要就点掉。
function applyDefault(dir) {
  const marks = {};
  for (const w of exam.words) {
    if (dir === 'c2e') marks[w.uid + ':en'] = true;
    else w.senses.forEach((s, i) => { if (s.on) marks[w.uid + ':s' + i] = true; });
  }
  for (const p of exam.phrases) {
    if (dir === 'c2e') marks[p.uid + ':en'] = true;
    else if (p.zh) marks[p.uid + ':zh'] = true;
  }
  for (const s of exam.sentences) defaultSentenceMarks(s, marks);
  exam.marks = marks;
}

// ---------- 渲染 ----------
function count() {
  return exam.words.length + exam.phrases.length + exam.sentences.length;
}

function secHead(title, n, addId) {
  return '<div class="sec-head">' + title + '<span class="n">' + n + '</span></div>';
}

function render() {
  const total = count();
  document.body.dataset.stage = stage;
  $('cnt').textContent = exam.words.length + ' 词 · ' + exam.phrases.length + ' 短语 · ' + exam.sentences.length + ' 句';
  $('stage-label').textContent = stage === 'edit' ? '第 1 步 · 改内容' : '第 2 步 · 勾选要考的部分';
  $('sub').innerHTML = total + ' 条' + (exam.source ? ' · 源文 ' + String(exam.source).replace(/\s+/g, ' ').trim().length + ' 字符' : '');
  $('empty').hidden = total > 0;

  $('seg').hidden = stage !== 'mark';
  $('pick').hidden = stage !== 'mark';
  $('all').hidden = stage !== 'mark';
  $('none').hidden = stage !== 'mark';
  $('to-edit').hidden = stage !== 'mark';
  $('to-mark').hidden = stage !== 'edit';
  $('gen').hidden = stage !== 'mark';

  if (stage === 'mark') {
    for (const b of $('seg').querySelectorAll('button')) b.classList.toggle('on', b.dataset.dir === exam.dir);
    const n = Object.keys(exam.marks).filter((k) => exam.marks[k]).length;
    $('pick').innerHTML = '已勾选 <b>' + n + '</b> 处';
    $('hint').textContent = '灰色虚线框住的就是要考的部分，点一下取消，再点一下勾回来。以「一个英文词 / 一个中文词」为一组，所以可以只考词，也可以只考某个义项。';
  } else {
    $('hint').textContent = '这份内容与选词台分开保存：改这里不会动那边的选词；从选词台再生成一次会重置成那边的结果。词、词性、释义、短语、句子都能直接改，行可以删，也可以自己加。';
  }

  $('sec-w').innerHTML = secHead('Words', exam.words.length) + exam.words.map((w) => rowWord(w)).join('') +
    (stage === 'edit' ? '<button class="add" data-add="w">+ 加一个词</button>' : '');
  $('sec-p').innerHTML = secHead('Phrases', exam.phrases.length) + exam.phrases.map((p) => rowPhrase(p)).join('') +
    (stage === 'edit' ? '<button class="add" data-add="p">+ 加一个短语</button>' : '');
  $('sec-s').innerHTML = secHead('Sentences', exam.sentences.length) + exam.sentences.map((s) => rowSent(s)).join('') +
    (stage === 'edit' ? '<button class="add" data-add="s">+ 加一个句子</button>' : '');
}

function senseChips(w) {
  return w.senses.map((s, i) =>
    '<button class="sense' + (s.on ? ' on' : '') + '" data-sense="' + i + '" ' +
    'title="' + (s.on ? '这一条会印进清单，点一下取消' : '这一条先不印，点一下加回来；双击可以改字') + '">' +
    esc(s.t || '（空）') + '</button>').join('');
}

function rowWord(w) {
  if (stage === 'edit') {
    return '<div class="row" data-uid="' + w.uid + '">' +
      '<span class="en-wrap"><input class="en" value="' + esc(w.base) + '" spellcheck="false" aria-label="单词">' +
      bandMark(w.band, '词频符号 ' + (BAND_MARK[w.band] || '?') + '（按原词定档，改名后不跟着变）') + '</span>' +
      '<input class="pos" value="' + esc(w.abbr) + '" aria-label="词性简写">' +
      '<span class="senses">' + senseChips(w) +
      '<button class="add-sense" data-add-sense="1" title="加一个义项">＋</button></span>' +
      '<button class="del" title="删掉这条">×</button></div>';
  }
  const us = unitsOf('w', w);
  const en = us[0];
  const zh = us.slice(1);
  return '<div class="row mark-row" data-uid="' + w.uid + '">' +
    '<span class="en-cell">' + unitBtn(en) + '</span>' +
    (w.abbr ? '<span class="pos">' + esc(w.abbr) + '</span>' : '') +
    zh.map(unitBtn).join('<span class="sep">；</span>') +
    (zh.length ? '' : '<span class="pos">待补释义</span>') +
    '</div>';
}

function rowPhrase(p) {
  if (stage === 'edit') {
    return '<div class="row" data-uid="' + p.uid + '">' +
      '<input class="en" value="' + esc(p.text) + '" spellcheck="false" aria-label="短语">' +
      '<input class="zh" value="' + esc(p.zh) + '" aria-label="短语释义">' +
      '<button class="del" title="删掉这条">×</button></div>';
  }
  const us = unitsOf('p', p);
  return '<div class="row mark-row" data-uid="' + p.uid + '">' +
    '<span class="en-cell">' + unitBtn(us[0]) + '</span>' +
    (us[1] ? '<span class="sep">→</span>' + unitBtn(us[1]) : '<span class="pos">待补释义</span>') +
    '</div>';
}

function rowSent(s) {
  if (stage === 'edit') {
    return '<div class="row sent" data-uid="' + s.uid + '">' +
      '<textarea spellcheck="false" aria-label="句子">' + esc(s.text) + '</textarea>' +
      '<div class="zh-line"><input class="zh" value="' + esc(s.zh) + '" aria-label="译文">' +
      '<button class="del" title="删掉这条">×</button></div></div>';
  }
  // 句子里的每个词单独可点：勾上就是默写时留空，取消就印出来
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
        'aria-pressed="' + on + '" title="' + (on ? '默写时留空，点一下取消' : '点一下让这个词留空') + '">' + esc(t.text) + '</button>';
    } else {
      body += esc(t.text);
    }
  });
  body += esc(String(s.text.slice(last)));
  const whole = Boolean(exam.marks[s.uid]);
  return '<div class="sent-mark" data-uid="' + s.uid + '">' +
    '<div class="sent-line">' + body + '</div>' +
    '<div class="sent-foot">' +
    '<button class="unit sent-whole' + (whole ? ' on' : '') + '" data-unit="' + esc(s.uid) + '" aria-pressed="' + whole + '" ' +
    'title="' + (whole ? '这句进默写清单，点一下整句撤掉' : '点一下把这句放进默写清单') + '">整句</button>' +
    (s.zh ? '<span class="zh">' + esc(s.zh) + '</span>' : '') +
    '</div></div>';
}

function unitBtn(u) {
  const on = Boolean(exam.marks[u.key]);
  return '<button class="unit' + (u.type === 'en' ? ' en' : '') + (on ? ' on' : '') +
    '" data-unit="' + esc(u.key) + '" aria-pressed="' + on + '" title="' + (on ? '点一下取消' : '点一下勾上') + '">' +
    esc(u.text || '（空）') + (u.type === 'en' ? bandMark(u.band) : '') + '</button>';
}

// ---------- 编辑 ----------
function findUid(uid) {
  return exam.words.find((w) => w.uid === uid) || exam.phrases.find((p) => p.uid === uid) ||
    exam.sentences.find((s) => s.uid === uid) || null;
}

document.querySelector('.paper').addEventListener('input', (e) => {
  const row = e.target.closest('[data-uid]');
  if (!row) return;
  const item = findUid(row.dataset.uid);
  if (!item) return;
  const t = e.target;
  const oldBase = 'base' in item ? item.base : '';
  if (t.classList.contains('en') && 'base' in item) item.base = t.value;
  else if (t.classList.contains('en') && 'text' in item) item.text = t.value;
  else if (t.classList.contains('pos')) item.abbr = t.value; // 认简写，掉成空就是没有词性
  else if (t.classList.contains('zh')) {
    if ('zh' in item) {
      // 句子和短语都只有一个中文
      if (t.tagName === 'TEXTAREA') item.text = t.value; else item.zh = t.value;
    }
  } else if (t.tagName === 'TEXTAREA') item.text = t.value;
  // 单词改名后，指过来的延伸关系跟着改，不然子词会掉成根词
  if (t.classList.contains('en') && 'base' in item && oldBase && oldBase !== item.base) {
    for (const w of exam.words) if (w.via && w.via.from === oldBase) w.via.from = item.base;
  }
  save();
  // 只更新计数，不重绘，避免输入焦点丢
  $('cnt').textContent = exam.words.length + ' 词 · ' + exam.phrases.length + ' 短语 · ' + exam.sentences.length + ' 句';
  // 刚敲的词/短语/句子，停手一秒后交给 AI 补释义与分析
  if (t.classList.contains('en') || t.tagName === 'TEXTAREA') queueAiFill(800);
});

// 双击义项就地改字；回车提交、Esc 放弃
function editSense(chip) {
  const row = chip.closest('[data-uid]');
  const item = row ? findUid(row.dataset.uid) : null;
  const i = Number(chip.dataset.sense);
  if (!item || !item.senses[i]) return;
  const input = document.createElement('input');
  input.className = 'sense-edit';
  input.value = item.senses[i].t;
  input.setAttribute('aria-label', '义项');
  chip.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const commit = (keep) => {
    if (done) return;
    done = true;
    const t = input.value.trim();
    if (!t) item.senses.splice(i, 1);
    else if (keep) item.senses[i].t = t;
    save();
    render();
  };
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); commit(true); }
    else if (ev.key === 'Escape') { ev.preventDefault(); commit(false); }
  });
  input.addEventListener('blur', () => commit(true));
}

document.querySelector('.paper').addEventListener('dblclick', (e) => {
  const chip = e.target.closest('.sense');
  if (chip) { e.preventDefault(); editSense(chip); }
});

document.querySelector('.paper').addEventListener('click', (e) => {
  const add = e.target.closest('.add');
  if (add) {
    if (add.dataset.add === 'w') exam.words.push({ uid: 'w' + Date.now(), base: '', pos: '', abbr: '', senses: [], ai: false, depth: 0, via: null });
    if (add.dataset.add === 'p') exam.phrases.push({ uid: 'p' + Date.now(), text: '', zh: '' });
    if (add.dataset.add === 's') exam.sentences.push({ uid: 's' + Date.now(), text: '', zh: '', grammar: null });
    save();
    render();
    const rows = document.querySelectorAll('[data-uid]');
    const last = rows[rows.length - 1];
    if (last) { const f = last.querySelector('input, textarea'); if (f) f.focus(); }
    queueAiFill(1200);
    return;
  }
  const addSense = e.target.closest('.add-sense');
  if (addSense) {
    const uid = addSense.closest('[data-uid]').dataset.uid;
    const item = findUid(uid);
    if (!item) return;
    item.senses.push({ t: '', on: true });
    save();
    render();
    const row = document.querySelector('[data-uid="' + uid + '"]');
    const chips = row ? row.querySelectorAll('.sense') : null;
    if (chips && chips.length) editSense(chips[chips.length - 1]);
    return;
  }
  const sense = e.target.closest('.sense');
  if (sense) {
    const uid = sense.closest('[data-uid]').dataset.uid;
    const item = findUid(uid);
    const i = Number(sense.dataset.sense);
    if (!item || !item.senses[i]) return;
    // 至少留一条：全取消掉就变成没有释义可背了
    if (item.senses[i].on && item.senses.filter((s) => s.on).length === 1) return;
    item.senses[i].on = !item.senses[i].on;
    save();
    render();
    return;
  }
  const del = e.target.closest('.del');
  if (del) {
    const uid = del.closest('[data-uid]').dataset.uid;
    const idxW = exam.words.findIndex((w) => w.uid === uid);
    if (idxW >= 0) {
      const base = exam.words[idxW].base;
      exam.words.splice(idxW, 1);
      // 子词没了父词，退回成根词
      for (const w of exam.words) if (w.via && w.via.from === base) w.via = null;
    }
    const idxP = exam.phrases.findIndex((p) => p.uid === uid);
    if (idxP >= 0) exam.phrases.splice(idxP, 1);
    const idxS = exam.sentences.findIndex((s) => s.uid === uid);
    if (idxS >= 0) exam.sentences.splice(idxS, 1);
    for (const k of Object.keys(exam.marks)) if (k === uid || k.startsWith(uid + ':')) delete exam.marks[k];
    save();
    render();
    return;
  }
  const unit = e.target.closest('.unit');
  if (unit) {
    const k = unit.dataset.unit;
    const row = unit.closest('[data-uid]');
    const s = row ? exam.sentences.find(function (x) { return x.uid === row.dataset.uid; }) : null;
    if (s && k === s.uid) {
      // 「整句」只管进不进清单；第一次打开时补一套默认留空
      if (exam.marks[k]) delete exam.marks[k];
      else { exam.marks[k] = true; seedSentenceMarks(s); }
    } else {
      // 第一次点某个词，先把默认留空落成显式勾选，再改这一个
      if (s) seedSentenceMarks(s);
      if (exam.marks[k]) delete exam.marks[k]; else exam.marks[k] = true;
    }
    save();
    render();
  }
});

// ---------- 顶栏 ----------
$('to-mark').addEventListener('click', () => {
  if (!count()) return;
  // 第一次进勾选，按默认问法铺一遍；之后保留用户的手工勾选
  if (!Object.keys(exam.marks).length) applyDefault(exam.dir);
  stage = 'mark';
  save();
  render();
});

$('to-edit').addEventListener('click', () => {
  stage = 'edit';
  render();
});

$('seg').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-dir]');
  if (!b) return;
  exam.dir = b.dataset.dir;
  applyDefault(exam.dir);
  save();
  render();
});

$('all').addEventListener('click', () => {
  for (const w of exam.words) for (const u of unitsOf('w', w)) exam.marks[u.key] = true;
  for (const p of exam.phrases) for (const u of unitsOf('p', p)) exam.marks[u.key] = true;
  for (const s of exam.sentences) {
    exam.marks[s.uid] = true;
    tokensOf(s).forEach((t, i) => { if (t.kind === 'word') exam.marks[s.uid + ':w' + i] = true; });
  }
  save();
  render();
});

$('none').addEventListener('click', () => {
  exam.marks = {};
  save();
  render();
});

// 历史栏的临时标题：先用文章第一句顶着，服务端随后会用 AI 换成中文目录标题
function fallbackHistoryTitle(p) {
  const src = String(p.source || '').replace(/\s+/g, ' ').trim();
  const first = (src.match(/^.*?[.!?](?=\s|$)/) || [src])[0].trim();
  const words = first.split(/\s+/).filter(Boolean);
  const short = words.slice(0, 9).join(' ');
  return (short || '未命名清单') + (words.length > 9 ? '…' : '');
}

function payload() {
  const words = exam.words.filter((w) => w.base.trim()).map((w) => ({
    uid: w.uid, base: w.base.trim(), pos: w.pos, abbr: w.abbr.trim(),
    items: w.senses.map((s) => s.t), on: w.senses.map((s) => Boolean(s.on)),
    ai: w.ai, depth: w.depth, via: w.via, band: w.band || null,
  }));
  const marks = Object.keys(exam.marks).filter((k) => exam.marks[k]);
  return {
    v: 1, createdAt: exam.createdAt, source: exam.source, dir: exam.dir,
    words,
    phrases: exam.phrases.filter((p) => p.text.trim()).map((p) => ({ uid: p.uid, text: p.text.trim(), zh: p.zh.trim(), ai: Boolean(p.zh) })),
    sentences: exam.sentences.filter((s) => s.text.trim()).map((s) => ({ uid: s.uid, text: s.text.trim(), zh: s.zh, grammar: s.grammar })),
    marks,
  };
}

$('gen').addEventListener('click', async () => {
  const p = payload();
  if (!(p.words.length + p.phrases.length + p.sentences.length)) return;
  try {
    sessionStorage.setItem(SHEET_KEY, JSON.stringify(p));
  } catch {
    alert('浏览器存不下这份清单，先少选一些');
    return;
  }
  // 存一份到账号历史；失败不拦跳转
  try {
    const res = await fetch('/api/history', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'sheet',
        title: fallbackHistoryTitle(p),
        autoTitle: true,
        payload: p,
      }),
      signal: AbortSignal.timeout(2000),
    });
    if (res.status === 409) alert('历史记录已满。去主页删掉旧记录，或订阅扩容；这份清单仍会打开。');
  } catch {}
  location.href = '/public/sheet.html?mode=dict';
});

function startExamTour() {
  startTour([
    {
      target: '#to-mark',
      title: '先核对内容',
      text: '词、词性、释义、短语、句子都能直接改，行也能删。这份副本和选词台分开保存。点「勾选考查」继续。',
      advance: 'click',
      delay: 400,
    },
    {
      target: '#seg button[data-dir="e2c"]',
      title: '选问法：中译英还是英译中',
      text: '默认中译英，留英文。点「英译中」，右侧就换成留中文；每个词、每条义项还能单独再点。',
      advance: 'click',
      delay: 400,
    },
    {
      target: '#sec-w .mark-row .unit.en',
      title: '点一下，灰虚线就框住',
      text: '框住的就是要考的部分，以「一个英文词 / 一个中文词」为一组；再点一下取消。左边词和右边义项可以分开考。',
      advance: 'click',
      delay: 420,
    },
    {
      target: '#gen',
      title: '生成默写清单',
      text: '勾完点这里。同一份内容会先出默写卷；到清单页切「背诵」，就是答案齐全的背诵清单。',
      advance: 'click',
      terminal: true,
    },
  ], {
    end: { href: '/public/select.html', restart: '/public/select.html?demo=1' },
  });
}

render();
if (isTourActive()) {
  AI.configured = false;
  paintAi();
  const st = $('ai-status');
  if (st) st.textContent = '演示模式 · 不调用 AI';
  setTimeout(startExamTour, 360);
} else {
  aiCheck().then(() => queueAiFill(250));
}
