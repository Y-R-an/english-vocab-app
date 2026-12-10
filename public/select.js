// 选词台：左侧纸面文章 + 右侧 Words / Phrases / Sentences 三栏。
// 单击选词、拖选成短语或整句；左侧高亮与右侧清单双向对应。
import { tokenizeDocument, POS_LABEL } from '/src/tokenizer.js';
import { createDict, EXAMS } from '/src/dict.js';
import { buildFreqLevels } from '/src/freq-level.js';
import { registerFreqSource, freqSource, freqSourceList, gaokaoSource, generalSource } from './freq-sources.js';
import { segmentMarks, GRAMMAR_CATS, normalizeGrammar } from '/src/ai.js';
import { callAi, isByok, onAiUsage } from './ai-config.js';
import { mountDock, morphTrack } from './dock.js';
import { getHistory, saveHistory, deriveTitle } from './local-history.js';
import { mountHistoryDrawer } from './history-drawer.js';
import { mountPageNav } from './pagenav.js';
import { DEMO_TEXT } from './demo-data.js'; // 只给 ?showcase=1 的截图/回归用
import { $, esc, readJSON, writeJSON } from './lib/store.js';
import { visit, renderSteps, saveSelectDraft, loadSelectDraft, clearSelectDraft } from './flow.js';

const docEl = $('doc');
const scrollEl = $('scroll');
const railEl = document.getElementById('rail');
const railScrollEl = document.getElementById('rail-scroll');

let dict = null;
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
function setFocus(kind, key) {
  state.focus = kind ? { kind, key: String(key || '') } : null;
}
function isFocused(kind, key) {
  return Boolean(state.focus && state.focus.kind === kind && state.focus.key === String(key || ''));
}

// 原顺序：词/短语/句都按在原文里第一次出现的位置排
function firstGi(e) {
  const g = e && e.gis && e.gis.length ? Number(e.gis[0]) : NaN;
  return Number.isFinite(g) ? g : Number.MAX_SAFE_INTEGER;
}

// 标题带占的高度：CSS 变量 --rail-head，JS 量出来才是真的
function railHeadHeight() {
  if (!railEl) return 64;
  const v = parseFloat(getComputedStyle(railEl).getPropertyValue('--rail-head'));
  return Number.isFinite(v) && v > 0 ? v : 64;
}

// 把右栏滚到某一条，留出标题带的高度，别让卡片贴着上沿
function railTo(kind, key, behavior = 'smooth') {
  if (!railEl || !railScrollEl) return;
  const li = [...railScrollEl.querySelectorAll('li[data-kind]')]
    .find((el) => el.dataset.kind === kind && el.dataset.key === String(key));
  if (!li) return;
  const top = li.getBoundingClientRect().top - railScrollEl.getBoundingClientRect().top +
    railScrollEl.scrollTop - railHeadHeight() - 8;
  railScrollEl.scrollTo({ top: Math.max(0, top), behavior });
}

let railMini = false;
function setRailMini(on) {
  railMini = Boolean(on);
  if (railEl) railEl.classList.toggle('mini', railMini);
  const btn = $('rail-mini');
  if (btn) {
    btn.setAttribute('aria-pressed', String(railMini));
    btn.title = railMini ? '正常显示' : '缩略显示';
    btn.setAttribute('aria-label', btn.title);
  }
  // 换排版之后位置全变了，直接回顶部（正常⇄缩略都一样）
  if (railScrollEl) railScrollEl.scrollTop = 0;
}

// 词性一律英文简写（纸面上就是 n./vt./adj.），与词库的 POS_ABBR 对齐
const POS_ABBR_UI = {
  n: 'n.', v: 'v.', adj: 'adj.', adv: 'adv.', pron: 'pron.', det: 'det.', prep: 'prep.',
  conj: 'conj.', num: 'num.', aux: 'aux.', modal: 'modal.', rel: 'rel.', np: 'n.', '?': '',
};
const posZh = (p) => (dict && dict.posAbbr(p)) || POS_ABBR_UI[p] || '';

// 词性 -> 配色组。配色只在 CSS 里定义，这里只负责归类。
const PC_GROUP = { n: 'n', v: 'v', adj: 'adj', adv: 'adv', pron: 'pron', det: 'other', prep: 'other', conj: 'other', num: 'other', aux: 'other', modal: 'other', rel: 'other' };
const pcOf = (p) => PC_GROUP[p] || 'x';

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
const REDO_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4.5V10h-5.5"/></svg>';
function acts(kind, key) {
  const k = esc(key);
  return '<span class="acts">' +
    '<button class="redo" type="button" data-kind="' + kind + '" data-key="' + k + '" title="重做这一条" aria-label="重做这一条">' + REDO_ICON + '</button>' +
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

// 本轮 AI 用量：面板里显示 token 与估算金额。
// 云端按 2 元 / 8 元每百万估算；自带 Key 用服务商价，拿不到就明说「按服务商计费」。
const usage = { tokens: 0, cost: 0, priced: true, calls: 0 };
const PRICE_IN = 2;
const PRICE_OUT = 8;

function renderAi() {
  const dot = $('ai-dot');
  if (dot) dot.dataset.on = AI.configured ? '1' : '0';
  const tok = $('ai-tok');
  const cost = $('ai-cost');
  if (!tok || !cost) return;
  if (AI.configured === null) { tok.textContent = '检查 AI 中…'; cost.textContent = ''; return; }
  if (!AI.configured) { tok.textContent = '未配置 AI'; cost.textContent = ''; return; }
  if (!usage.calls) { tok.textContent = '本轮未用 AI'; cost.textContent = ''; return; }
  tok.textContent = '本轮 ' + usage.tokens.toLocaleString('en-US') + ' tokens';
  cost.textContent = usage.priced ? '≈ ¥' + usage.cost.toFixed(4) : '按服务商计费';
}

onAiUsage((d) => {
  const u = d && d.usage;
  if (!u) return;
  const pt = Number(u.promptTokens || 0);
  const ct = Number(u.completionTokens || 0);
  usage.calls += 1;
  usage.tokens += Number(u.totalTokens || pt + ct || 0);
  const c = u.costYuan == null
    ? (d.mode === 'byok' ? null : (pt * PRICE_IN + ct * PRICE_OUT) / 1e6)
    : Number(u.costYuan);
  if (c == null || !Number.isFinite(c)) usage.priced = false;
  else usage.cost += c;
  renderAi();
});

// ---- 右下控件坞：五个方块，条 ↔ 环由同一个进度驱动 ----
const dock = mountDock($('dock'));
const levelRail = morphTrack($('level-rail'), { dots: 5, radius: 17, inset: 44, stroke: 6, selStroke: 3, tick: 4.5 });
const aiRail = morphTrack($('ai-rail'), { dots: 11, radius: 15, inset: 26, stroke: 1.6, select: false, tick: 0, barY: 44 });
dock.attachRail('level', levelRail);
dock.attachRail('ai', aiRail);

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
    if (o && o.grammar) for (const [k, v] of Object.entries(o.grammar)) AI.grammar.set(k, v);
    if (o && o.tr) for (const [k, v] of Object.entries(o.tr)) AI.tr.set(k, v);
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
    AI.configured = true;
    renderAi();
    queueAi();
    return;
  }
  try {
    const r = await fetch('/api/ai/status');
    const j = await r.json();
    AI.configured = Boolean(j && j.configured);
  } catch {
    AI.configured = false;
  }
  if (AI.configured === false) tip('未配置 AI：去「AI 服务」加一个自己的 Key，或让管理员写 .env 用云端');
  // 首屏渲染常常早于这次探测：探测回来再补一遍，别让缺释义的项一直挂着
  if (AI.configured) queueAi();
  renderAi();
}


// 这个词第一次出现所在的整句，给 AI 当语境（释义要按语境取，不能只按拼写）
function contextOf(base) {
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

function contextOfPhrase(p) {
  const first = p.gis && p.gis.length ? p.gis[0] : -1;
  const s = first >= 0 ? sentenceAt(first) : null;
  return s ? s.text : '';
}

function queueAi() {
  if (!state.doc || !AI.configured) return;
  queueGlosses();
  for (const s of state.sentences.values()) { queueGrammar(s); queueTranslate(s); }
}

let glossTimer = 0;

function queueGlosses() {
  const miss = [];
  for (const w of state.words.values()) {
    if (dictGloss(w) || AI.gloss.has(w.base) || AI.pendingG.has(w.base) || AI.missG.has(w.base)) continue;
    miss.push({ w: w.base, ctx: contextOf(w.base) });
  }
  // 短语在词库里基本查不到，同样交给 AI，key 用短语原文
  for (const p of state.phrases.values()) {
    const k = p.text.toLowerCase();
    if (AI.gloss.has(k) || AI.pendingG.has(k) || AI.missG.has(k)) continue;
    miss.push({ w: k, ctx: contextOfPhrase(p) });
  }
  if (!miss.length) return;
  const batch = miss.slice(0, 24);
  for (const it of batch) AI.pendingG.add(it.w);
  clearTimeout(glossTimer);
  glossTimer = setTimeout(() => flushGloss(batch), 140);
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
  setTimeout(() => flushGloss(again, why), 500);
}

async function flushGloss(batch, why) {
  const got = new Set();
  try {
    const j = await callAi({ task: 'gloss', items: batch, retry: why || undefined });
    for (const it of j.items || []) {
      if (it && it.w && it.zh) { AI.gloss.set(it.w, { zh: it.zh, pos: it.pos || '' }); got.add(it.w); }
    }
    for (const it of batch) if (!got.has(it.w)) AI.missG.add(it.w);
    aiSave();
    if (!why) retryGlosses(batch.filter((it) => !got.has(it.w)), 'miss');
  } catch (err) {
    console.warn('AI 补释义失败：', err);
    for (const it of batch) if (!got.has(it.w)) AI.missG.add(it.w);
    tip('AI 补释义失败，' + String(err.message || err));
    if (!why) retryGlosses(batch.filter((it) => !got.has(it.w)), 'miss');
  } finally {
    for (const it of batch) AI.pendingG.delete(it.w);
    renderRail();
  }
}

// 单词、短语共用一条补释义的路：重做（👎）和自动补漏都走这里
async function askGlossOne(key, ctx, why) {
  AI.pendingG.add(key);
  renderRail();
  const got = new Set();
  try {
    const j = await callAi({ task: 'gloss', items: [{ w: key, ctx: ctx || '' }], retry: why || undefined });
    for (const it of j.items || []) {
      if (it && it.w && it.zh) { AI.gloss.set(it.w, { zh: it.zh, pos: it.pos || '' }); got.add(it.w); }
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
  if (!why && AI.missS.has(s.key)) return;
  AI.pendingS.add(s.key);
  setTimeout(renderRail, 0);
  try {
    const j = await callAi({ task: 'grammar', sentence: s.text, retry: why || undefined });
    if (j.data) { AI.grammar.set(s.key, j.data); AI.missS.delete(s.key); }
    else if (!why && bumpTry('s:' + s.key) < RETRY_MAX) {
      // 没标注出来：隔一会儿带 retry 再问一次，别让这张卡停在「未能标注」
      AI.missS.add(s.key);
      setTimeout(() => queueGrammar(s, 'miss'), 600);
    } else AI.missS.add(s.key);
    aiSave();
  } catch (err) {
    console.warn('AI 语法标注失败：', err);
    AI.missS.add(s.key);
    tip('AI 句法标注失败，' + String(err.message || err));
  } finally {
    AI.pendingS.delete(s.key);
    renderRail();
  }
}

// 句子被点 👎：丢掉这条标注，带 retry 重新分析
async function retryGrammarOnce(s) {
  AI.pendingS.add(s.key);
  renderRail();
  try {
    const j = await callAi({ task: 'grammar', sentence: s.text, retry: 'bad' });
    if (j.data) { AI.grammar.set(s.key, j.data); AI.missS.delete(s.key); }
    else AI.missS.add(s.key);
    aiSave();
  } catch (err) {
    console.warn('AI 重做标注失败：', err);
    AI.missS.add(s.key);
    tip('重做失败，' + String(err.message || err));
  } finally {
    AI.pendingS.delete(s.key);
    renderRail();
  }
}


async function queueTranslate(s) {
  if (!s || !AI.configured) return;
  if (AI.tr.has(s.key) || AI.pendingT.has(s.key) || AI.missT.has(s.key)) return;
  AI.pendingT.add(s.key);
  try {
    const j = await callAi({ task: 'translate', sentences: [s.text] });
    const it = (j.items || [])[0];
    if (it && it.zh) AI.tr.set(s.key, it.zh);
    else AI.missT.add(s.key);
    aiSave();
  } catch (err) {
    console.warn('AI 译文失败：', err);
    AI.missT.add(s.key);
  } finally {
    AI.pendingT.delete(s.key);
    renderRail();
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
  docEl.innerHTML = out.join('');
  requestAnimationFrame(() => {
    scrollEl.classList.toggle('at-end', scrollEl.scrollHeight <= scrollEl.clientHeight + 2);
  });
}

const spanOf = (gi) => docEl.querySelector('span[data-gi="' + gi + '"]');

// 同一个词的全部出现位置（清单按原形归并，高亮同步所有出现处）
function occurrencesOfBase(base) {
  const gis = [];
  for (const t of state.doc.tokens) if (t.kind === 'word' && t.base === base) gis.push(t.gi);
  return gis;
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

const CLS = ['hl-word', 'hl-sent'];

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
  layer.textContent = '';
  if (!state.phrases.size) return;
  const docRect = docEl.getBoundingClientRect();
  // 入场动画只在「短语集合变了」的时候放一次；重排/缩放引起的重画不该让色条重新长一遍
  const sig = [...state.phrases.keys()].join('|');
  const animate = layer.dataset.sig !== sig;
  layer.dataset.sig = sig;
  // 只占字高的下半截；同一短语内相邻词按中线拼接，拼缝处直角，所以整条是一条连续的色带
  const put = (gis, keepStart, keepEnd) => {
    for (const run of markRuns(gis)) {
      // 朝着空隙的一端不外扩、直角收口：那个方向表示「还没完」，留给下一截去接
      for (const s of markSlices(run, keepStart ? HL_PAD : 0, keepEnd ? HL_PAD : 0)) {
        const d = document.createElement('div');
        d.className = 'band';
        if (!animate) d.style.animation = 'none';
        d.style.left = (s.left - docRect.left).toFixed(2) + 'px';
        d.style.width = (s.right - s.left).toFixed(2) + 'px';
        d.style.top = (s.top - docRect.top + s.height * HL_MID).toFixed(2) + 'px';
        d.style.height = (s.height * (1 - HL_MID)).toFixed(2) + 'px';
        const bl = s.first && keepStart ? HL_R : 0;
        const br = s.last && keepEnd ? HL_R : 0;
        d.style.borderRadius = '0 0 ' + br + 'px ' + bl + 'px';
        layer.appendChild(d);
      }
    }
  };
  for (const p of state.phrases.values()) {
    const gis = p.gis.slice().sort((a, b) => a - b);
    const head = p.head || 0, tail = p.tail || 0;
    if (!head || !tail) { put(gis, true, true); continue; }
    // 中间夹成分的短语：头尾各画一段，中间的空隙留白，朝空隙的一端直角收口（= 还没完）
    put(gis.slice(0, head), true, false);
    put(gis.slice(gis.length - tail), false, true);
  }
}

// ---- 高亮切片：单词/整句的底色画在 #hl 覆盖层上 ----
// 每个 token 取字形框（不含 .tk 的 padding），连续选中的 token 连成 run；
// run 内按行（top 差 < 4px）分段，段内相邻 token 以「前一个的右边缘 + 后一个的左边缘」的中线为界。
// 这样拼缝两侧共享同一条边、同一上下边，不会互相压住，也不会留缝。
function glyphRects(gi) {
  const el = spanOf(gi);
  if (!el) return [];
  const rg = document.createRange();
  rg.selectNodeContents(el);
  return Array.from(rg.getClientRects()).filter((r) => r.width > 0.5 && r.height > 0.5);
}

function markRuns(gis) {
  const runs = [];
  let cur = null;
  for (const gi of gis.slice().sort((a, b) => a - b)) {
    const rect = glyphRects(gi)[0];
    if (!rect) continue;
    const last = cur && cur[cur.length - 1];
    if (!last || gi !== last.gi + 1) { cur = []; runs.push(cur); }
    cur.push({ gi, rect });
  }
  return runs;
}

function markSlices(run, padStart = HL_PAD, padEnd = HL_PAD) {
  const lines = [];
  for (const it of run) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(line.top - it.rect.top) < 4) {
      line.items.push(it);
      line.top = Math.min(line.top, it.rect.top);
      line.bottom = Math.max(line.bottom, it.rect.bottom);
    } else {
      lines.push({ top: it.rect.top, bottom: it.rect.bottom, items: [it] });
    }
  }
  const out = [];
  for (const line of lines) {
    line.items.sort((a, b) => a.rect.left - b.rect.left);
    const height = line.bottom - line.top;
    line.items.forEach((it, i) => {
      const prev = line.items[i - 1];
      const next = line.items[i + 1];
      const first = i === 0;
      const last = i === line.items.length - 1;
      // 中线分界；run 的两端多让出 pad，保留原来 5px 内边距带来的呼吸感
      const left = (prev ? (prev.rect.right + it.rect.left) / 2 : it.rect.left - padStart);
      const right = (next ? (it.rect.right + next.rect.left) / 2 : it.rect.right + padEnd);
      if (right - left < 1) return;
      out.push({ gi: it.gi, left, right, top: line.top, height, first, last });
    });
  }
  return out;
}

// 整句每行的字形范围：同一行（top 差 < 4px）合并，换行处断开
function lineRows(gis) {
  const rows = [];
  for (const gi of gis.slice().sort((a, b) => a - b)) {
    for (const r of glyphRects(gi)) {
      const last = rows[rows.length - 1];
      if (last && Math.abs(last.top - r.top) < 4) {
        last.left = Math.min(last.left, r.left);
        last.right = Math.max(last.right, r.right);
        last.top = Math.min(last.top, r.top);
        last.bottom = Math.max(last.bottom, r.bottom);
      } else {
        rows.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
      }
    }
  }
  return rows;
}

// 句子框：整句的字形范围向外放 HL_PAD，垫在最底下，与单词、短语的边界都各留一点距离。
// 一句话折行时不再是一行一个圆角块，而是把相邻两行拼成一整块：行与行严格相接（不留缝、不重叠），
// 接缝处左边或右边的横坐标如果对得上（差 ≤ 2R），就把偏内的一行拉到偏外那一行，接缝走直线、不收圆角；
// 差得多（> 2R）时才保留两个圆角——外行收正圆角、内行收负圆角，中间那段横边把两者连起来。
const SENT_R = 10;

// 整句在每一行占的范围：横向取 token 的字形框（跟单词高亮同一套），
// 纵向取 token 的行盒（句号这类标点高度不同，用字形框会把一行拆成几段假行）。
// 各行上下边因此完全一致，拼起来才严丝合缝。
function sentenceLineRects(gis) {
  const rows = [];
  for (const gi of gis.slice().sort((a, b) => a - b)) {
    const el = spanOf(gi);
    const box = el && el.getBoundingClientRect();
    if (!box) continue;
    for (const r of glyphRects(gi)) {
      const last = rows[rows.length - 1];
      if (last && Math.abs(last.top - box.top) < 4) {
        last.left = Math.min(last.left, r.left);
        last.right = Math.max(last.right, r.right);
      } else {
        rows.push({ left: r.left, right: r.right, top: box.top, bottom: box.bottom });
      }
    }
  }
  return rows;
}

// 一行一行的矩形先对齐成一条：上边接下边，横向边界能对上的对齐
function sentRows(gis) {
  const rows = sentenceLineRects(gis).map((r) => ({
    l: r.left - HL_PAD, r: r.right + HL_PAD, t: r.top - HL_PAD, b: r.bottom + HL_PAD,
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
  layer.textContent = '';
  if (!state.sentences.size) return;
  const docRect = docEl.getBoundingClientRect();
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'sent-svg');
  svg.setAttribute('width', String(docEl.offsetWidth));
  svg.setAttribute('height', String(docEl.offsetHeight));
  for (const s of state.sentences.values()) {
    const rows = sentRows(s.gis);
    if (!rows.length) continue;
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    // sentRows 拿到的是视口坐标，SVG 的坐标原点在覆盖层左上角，所以整体平移回去
    const layerRect = layer.getBoundingClientRect();
    path.setAttribute('transform', 'translate(' + (-layerRect.left).toFixed(2) + ',' + (-layerRect.top).toFixed(2) + ')');
    const pts = sentPoints(rows);
    if (window.__FOLIO_DEBUG) window.__sentDump = { rows, pts };
    path.setAttribute('d', sentD(pts));
    svg.appendChild(path);
  }
  layer.appendChild(svg);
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
  layer.textContent = '';
  const docRect = docEl.getBoundingClientRect();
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
      const d = document.createElement('div');
      d.className = 'hl-slice';
      d.dataset.pc = tk.dataset.pc || 'x';
      d.dataset.band = tk.dataset.band || 'base';
      d.style.left = (s.left - docRect.left).toFixed(2) + 'px';
      d.style.top = (s.top - docRect.top).toFixed(2) + 'px';
      d.style.width = (s.right - s.left).toFixed(2) + 'px';
      d.style.height = (half ? s.height * HL_MID : s.height).toFixed(2) + 'px';
      const a = s.first ? HL_R : 0;
      const b = s.last ? HL_R : 0;
      // 与短语重叠时只画上半，底边是和短语接上的拼缝，不收圆角
      d.style.borderRadius = half
        ? a + 'px ' + b + 'px 0 0'
        : a + 'px ' + b + 'px ' + b + 'px ' + a + 'px';
      layer.appendChild(d);
    }
  }
}

function paint() {
  for (const el of docEl.querySelectorAll('.tk, .ws')) el.classList.remove.apply(el.classList, CLS);
  const put = (gis, cls) => {
    for (const gi of gis) {
      const el = spanOf(gi);
      if (el) el.classList.add(cls);
    }
  };
  for (const s of state.sentences.values()) put(s.gis, 'hl-sent');
  for (const w of state.words.values()) put(w.gis, 'hl-word');
  paintSentence();
  paintBands();
  paintMarks();
}

// 窗口缩放 / 字体就绪后字形位置会变，高亮切片与色条都要跟着重画
function repaintMarks() {
  paintSentence();
  paintBands();
  paintMarks();
}
addEventListener('resize', () => requestAnimationFrame(repaintMarks));
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => repaintMarks());
// 正文重排（字体、AI 补全把某行撑长/缩短、窗口变化）后字形位置会变，覆盖层必须跟着重画；
// 只监听 #doc 的尺寸变化，避免 paint() 自己写 DOM 造成的循环。
if (typeof ResizeObserver !== 'undefined') {
  let roRaf = 0;
  new ResizeObserver(() => {
    if (roRaf) return;
    roRaf = requestAnimationFrame(() => { roRaf = 0; repaintMarks(); });
  }).observe(docEl);
}

function toggleWord(base, gi, from, rel) {
  if (!base) return;
  const cur = state.words.get(base);
  const inText = occurrencesOfBase(base);
  let added = false;
  // 从右栏联想加进来的词本来不在正文里，点文中同名词时应该「升格」成正文词，而不是取消
  if (cur && !cur.gis.length && inText.length) {
    cur.gis = inText;
    cur.via = null; // 进了正文就是根，不再挂在联想父节点下
    const t = state.doc.tokens[inText[0]];
    if (t && t.pos !== '?') cur.pos = t.pos;
    remember('w', base);
    added = true;
  } else if (cur) {
    state.words.delete(base);
    forget('w', base);
    if (isFocused('w', base)) state.focus = null;
  } else {
    const t = gi == null ? null : state.doc.tokens[gi];
    const pos = (t && t.pos !== '?') ? t.pos : (dict ? dict.posOf(base) : null);
    state.words.set(base, { base, pos, gis: inText, via: from ? { rel: rel || 'r', from } : null });
    remember('w', base);
    added = true;
  }
  if (added) setFocus('w', base);
  paint(); renderRail();
  if (added) railTo('w', base);
  queueDraftSave();
}

function togglePhrase(text, gis) {
  const key = text.toLowerCase();
  let added = false;
  if (state.phrases.has(key)) {
    state.phrases.delete(key);
    forget('p', key);
    if (isFocused('p', key)) state.focus = null;
  } else {
    state.phrases.set(key, { text, gis });
    remember('p', key);
    added = true;
  }
  if (added) setFocus('p', key);
  paint(); renderRail();
  if (added) railTo('p', key);
  queueDraftSave();
}

function toggleSentence(sent) {
  if (!sent) return;
  let added = false;
  if (state.sentences.has(sent.key)) {
    state.sentences.delete(sent.key);
    forget('s', sent.key);
    if (isFocused('s', sent.key)) state.focus = null;
  } else {
    state.sentences.set(sent.key, sent);
    remember('s', sent.key);
    added = true;
    queueTranslate(sent);
  }
  if (added) setFocus('s', sent.key);
  paint(); renderRail();
  if (added) railTo('s', sent.key);
  queueDraftSave();
}

function focusEntry(kind, key) {
  setFocus(kind, key);
  const bag = kind === 'w' ? state.words : kind === 'p' ? state.phrases : state.sentences;
  const e = bag.get(key);
  renderRail();
  railTo(kind, key);
  if (!e || !e.gis.length) return;
  const el = spanOf(e.gis[0]);
  if (!el) return;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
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
// 纸面默认只印前两条（见 buildSheet 的 on 数组），两处用的是同一次拆分结果。
function senseOf(w) {
  const pos = w.pos && w.pos !== '?' ? w.pos : null;
  const fromDict = () => {
    if (!dict || !dict.has(w.base)) return null;
    const s = dict.senses(w.base, { pos, limit: 99 });
    if (!s.items.length) return null;
    return {
      abbr: s.abbr || posZh(w.pos), pos: s.pos || w.pos || '',
      shown: s.items, items: s.items, more: 0, open: true, ai: false,
    };
  };
  const fromAi = () => {
    const a = AI.gloss.get(w.base);
    if (!a || !a.zh) return null;
    return { abbr: posZh(a.pos || w.pos), pos: a.pos || w.pos || '', shown: [a.zh], items: [a.zh], more: 0, open: true, ai: true };
  };
  // 点过 👎 的词：AI 重答的那条优先，否则重做的结果被词库挡着，用户看不到变化
  const hit = AI.forced.has(w.base) ? (fromAi() || fromDict()) : (fromDict() || fromAi());
  return hit || { abbr: posZh(w.pos), pos: w.pos || '', shown: [], items: [], more: 0, open: true, ai: false };
}

function glossOf(w) {
  const s = senseOf(w);
  return { zh: s.shown.join('；'), ai: s.ai };
}

// 句子卡片：从句底色 + 标记词三角 + 类型/先行词小标签（对照 PDF 第 9 页右栏）
function sentCard(s, compact) {
  const g = AI.grammar.get(s.key);
  // 按词边界截断，别把 rede… 这种半个词露出来
  const short = (() => {
    const n = 46;
    if (s.text.length <= n) return s.text;
    const cut = s.text.slice(0, n);
    const sp = cut.lastIndexOf(' ');
    return (sp > n * 0.6 ? cut.slice(0, sp) : cut) + '…';
  })();
  const zh = AI.tr.get(s.key);
  const zhLine = zh
    ? '<div class="sent-zh">' + esc(zh) + '</div>'
    : AI.pendingT.has(s.key) ? '<div class="sent-zh pending">译文中…</div>' : '';
  const clauseList = (g && g.clauses) || [];
  const pointList = (g && g.points) || [];
  if (compact || !g || (!clauseList.length && !pointList.length)) {
    const names = clauseList.map((c) => c.type).concat(pointList.map((p) => p.type || GRAMMAR_CATS[p.cat] || '考点'));
    const label = g
      ? (names.length ? names.join(' / ') : '未标出考点')
      : AI.pendingS.has(s.key) ? '分析中…' : AI.missS.has(s.key) ? '未能标注' : '语法待标注';
    // 屏幕用截断版，纸面用全文——默写纸要能照着抄整句
    return '<li class="sent compact' + (isFocused('s', s.key) ? ' on' : '') + '" data-kind="s" data-key="' + esc(s.key) + '">' +
      '<span class="w"><span class="w-short">' + esc(short) + '</span>' +
      '<span class="w-full">' + esc(s.text) + '</span></span>' +
      '<span class="g"><b class="empty">' + esc(label) + '</b>' + acts('s', s.key) + '</span>' + zhLine + '</li>';
  }
  const body = segmentMarks(s.text, g).map((seg) => {
    if (!seg.cls) return esc(seg.text);
    const isMk = seg.cls.split(' ')[0] === 'mk';
    return '<span class="' + seg.cls + '">' + (isMk ? '<i class="tri"></i>' : '') + esc(seg.text) + '</span>';
  }).join('');
  const chips = clauseList.map((c) => '<span class="chip s-' + c.cls + '">' + esc(c.type) + '</span>').join('') +
    pointList.map((p) => '<span class="chip g-' + p.cat + '" title="' + esc(p.explain || '') + '">' +
      esc(p.type || GRAMMAR_CATS[p.cat] || '考点') + '</span>').join('');
  const ants = clauseList.filter((c) => c.antecedent)
    .map((c) => '<span class="chip dim">先行词 ' + esc(c.antecedent) + '</span>').join('');
  // 说明按「从句 → 其它考点」排：先讲句子骨架，再讲时态、非谓语这些
  const notes = clauseList.filter((c) => c.explain).map((c) => '<li>' + esc(c.explain) + '</li>').join('') +
    pointList.filter((p) => p.explain).map((p) => '<li><b class="pt-cat g-' + p.cat + '">' +
      esc(GRAMMAR_CATS[p.cat] || '考点') + '</b> ' + esc(p.explain) + '</li>').join('');
  const mainBits = [g.main.subj, g.main.verb, g.main.obj].filter(Boolean).map(esc).join(' · ');
  return '<li class="sent' + (isFocused('s', s.key) ? ' on' : '') + '" data-kind="s" data-key="' + esc(s.key) + '">' +
    '<div class="sent-body">' + body + '</div>' +
    zhLine +
    '<div class="sent-chips">' + chips + ants + '</div>' +
    (notes ? '<ul class="sent-notes">' + notes + '</ul>' : '') +
    (mainBits ? '<div class="sent-main">主干：' + mainBits + '</div>' : '') +
    '<div class="sent-foot"><span class="ai-tag">AI 标注</span>' + acts('s', s.key) + '</div>' +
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

function wordCard(w, children) {
  const s = senseOf(w);
  const depth = depthOfWord(w.base);
  const via = w.via && state.words.has(w.via.from) ? w.via : null;
  let sub = s.abbr ? '<b class="pc-' + pcOf(s.pos) + '">' + esc(s.abbr) + '</b> ' : '';
  if (s.shown.length) {
    // 全部义项直接摊开，不再用 +N 折叠；问法（中写英 / 英写中）只在考查编辑器里出现
    sub += '<span class="zh">' + esc(s.shown.join('；')) + '</span>';
    if (s.ai) sub += '<i class="ai-dot" title="AI 按语境补的释义">AI</i>';
  }
  else if (AI.pendingG.has(w.base)) sub += '<span class="empty pending">补释义中…</span>';
  else sub += '<span class="empty">待补释义</span>';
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
  return '<li class="word' + (isFocused('w', w.base) ? ' on' : '') + '" data-kind="w" data-key="' + esc(w.base) + '" data-depth="' + depth + '">' +
    '<span class="w">' + esc(w.base) + mark + outside + '</span>' +
    '<span class="g">' + sub.trim() + acts('w', w.base) + '</span>' +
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
  totalEl.textContent = total ? words.length + ' 词 · ' + phrases.length + ' 短语 · ' + sents.length + ' 句' : '还没选';
  const box = $('bk-groups');
  if (!box) return;
  if (!total) { box.innerHTML = '<div class="bk-empty">点文中的词、拖选短语或整句</div>'; return; }
  const chip = (kind, key, text) => '<button type="button" class="bk-chip" data-kind="' + kind + '" data-key="' + esc(key) + '" title="' + esc(text) + '">' + esc(text) + '</button>';
  const group = (label, chips) => chips.length
    ? '<div class="bk-group"><span class="bk-label">' + label + '</span><span class="bk-chips">' + chips.join('') + '</span></div>'
    : '';
  box.innerHTML =
    group('词', words.map((w) => chip('w', w.base, w.base))) +
    group('短语', phrases.map((p) => chip('p', p.text.toLowerCase(), p.text))) +
    group('句', sents.map((s) => chip('s', s.key, s.text.length > 42 ? s.text.slice(0, 42) + '…' : s.text)));
}

// 右栏永远把三类全摊开：词、短语、句各按原文里第一次出现的位置排，联想词挂在父词下面。
// 选中/点到的那一条只多展开细节（.on），其余行保持紧凑——不再有「只看一条」的过滤。
const byFirstAppear = (a, b) => firstGi(a) - firstGi(b);

function renderRail() {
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

  const emptyWordHint = state.bands.size && !state.words.size
    ? '这一段没有' + bandLabel(state.bands) + '词'
    : '单击文中的词';
  $('words').innerHTML = roots.length ? treeHtml(roots, new Set()) : '<li class="empty-row">' + emptyWordHint + '</li>';

  const P = phrases.map((p) => {
    const k = p.text.toLowerCase();
    const a = AI.gloss.get(k);
    const sub = a && a.zh
      ? esc(a.zh) + '<i class="ai-dot" title="AI 按语境补的释义">AI</i>'
      : AI.pendingG.has(k) ? '<span class="empty pending">补释义中…</span>'
        : '<span class="empty">待补释义</span>';
    return { key: k, title: p.text, sub };
  });
  $('phrases').innerHTML = P.length
    ? P.map((r) => item('p', r.key, r.title, r.sub)).join('')
    : '<li class="empty-row">拖选 2–4 个词</li>';

  $('sentences').innerHTML = sents.length
    ? sents.map((s) => sentCard(s, !isFocused('s', s.key))).join('')
    : '<li class="empty-row">拖选整句</li>';

  for (const id of ['sec-w', 'sec-p', 'sec-s']) {
    const el = $(id);
    if (el) el.classList.add('on');
  }

  setTimeout(queueAi, 0);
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
  levelRail.setRange(r ? r[0] : -1, r ? r[1] : -1);
  const src = activeSource();
  const nameEl = $('level-src-name');
  if (nameEl) nameEl.textContent = src ? src.label : '';
  const srcBtn = $('level-src');
  if (srcBtn) srcBtn.title = '换词频来源' + (src && src.hint ? '：' + src.hint : '');
  const clear = $('level-clear');
  if (clear) clear.disabled = !state.bands.size;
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
  writeJSON(localStorage, SRC_KEY, id);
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
  const dirty = state.words.size || state.phrases.size || state.sentences.size || state.bands.size;
  if (!dirty) { switchSource(id); return; }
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
      state.auto.add(t.base);
    }
  }
  state.recent = state.recent.filter((r) => r.kind !== 'w');
  if (state.words.size) remember('w', [...state.words.keys()][0]);
  // 自动标注换了档，原来那条卡可能已经不在选中里了
  state.focus = null;
  paint(); renderRail();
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
  const el = $('tip');
  el.textContent = text;
  el.classList.remove('hide');
  clearTimeout(tip.t);
  tip.t = setTimeout(() => el.classList.add('hide'), 2600);
}

// ---- 选中范围 -> 词 / 短语 / 整句 ----
const rangeOf = (from, to) => {
  const out = [];
  for (let i = from; i <= to; i++) out.push(i);
  return out;
};
function textOf(from, to) {
  const d = state.doc;
  return d.text.slice(d.tokens[from].start, d.tokens[to].end).replace(/\s+/g, ' ').trim();
}

// 拖选落下来之后怎么归类：
// ① 一个词 → 选词；② 正好是一整句 → 句子；③ 2–4 个词 → 连续短语；
// ④ 更长的范围 → 先请 AI 看「头 2–4 个词 + 尾 2–4 个词」能不能成一个中间夹成分的短语
//    （take … into account / make … clear），能就按短语收，不能才退回整句
async function routeSelection(gis) {
  const from = Math.min.apply(null, gis), to = Math.max.apply(null, gis);
  if (from === to) {
    const el = spanOf(from);
    toggleWord(el && el.dataset.base, from);
    return;
  }
  const n = to - from + 1;
  const sent = sentenceAt(from);
  if (sent && sent.gis.length === n && sent.gis[0] === from) { toggleSentence(sent); return; }
  if (n <= 4) { togglePhrase(textOf(from, to), rangeOf(from, to)); return; }
  if (n <= 12 && AI.configured && await tryGapPhrase(from, to)) return;
  if (n >= 5 && sent) toggleSentence(sent);
  else togglePhrase(textOf(from, to), rangeOf(from, to));
}

// 中间夹词的短语：让 AI 判断头取几个词、尾取几个词，并给出中文释义
async function tryGapPhrase(from, to) {
  const n = to - from + 1;
  const text = textOf(from, to);
  const key = text.toLowerCase();
  if (state.phrases.has(key)) return true;
  tip('识别短语中…');
  try {
    const j = await callAi({ task: 'phrase', text, count: n });
    const r = j && j.data;
    if (!r || !r.head || !r.tail) return false;
    const words = text.split(' ');
    const headText = words.slice(0, r.head).join(' ');
    const tailText = words.slice(n - r.tail).join(' ');
    addPhrase(headText + ' … ' + tailText, rangeOf(from, to), r);
    tip('识别为短语：' + headText + ' … ' + tailText + (r.zh ? '（' + r.zh + '）' : ''));
    return true;
  } catch (err) {
    console.warn('AI 短语识别失败：', err);
    return false;
  }
}

function addPhrase(text, gis, gap) {
  const key = text.toLowerCase();
  if (state.phrases.has(key)) return;
  // head / tail 是「头取几个词、尾取几个词」：中间那些词不算短语的一部分，
  // 纸面上头尾照画半高色条，中间只连一条底部虚线
  state.phrases.set(key, { text, gis, head: gap ? gap.head : null, tail: gap ? gap.tail : null });
  if (gap && gap.zh) AI.gloss.set(key, { zh: gap.zh, pos: '' });
  remember('p', key);
  setFocus('p', key);
  paint(); renderRail();
  railTo('p', key);
}

// 拖选后浏览器还会补一个 click，用这个标记把它吃掉，避免同一次拖选又被当成单击
let suppressClick = false;

// 监听挂在 document 上：从正文里往外拖时，mouseup 的落点常常已经不在 #doc 里
// （句号右侧、正文下方的空白），挂在 docEl 上根本收不到事件。起点是否在正文里由下面的 anchor 判断。
document.addEventListener('mouseup', () => {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return;
  const range = sel.getRangeAt(0);
  // 只看「按下点」在不在正文里：从最后一句往外拖（越过句号、拖出纸面）时 commonAncestor 会跑到
  // body/#stage，用旧的 contains 判断会整段丢掉；改成用 anchor 判断起点，选区伸到纸外也照收。
  const anchor = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
  if (!anchor || !docEl.contains(anchor)) return;
  const gis = [];
  for (const el of docEl.querySelectorAll('.tk')) {
    if (range.intersectsNode(el)) gis.push(Number(el.dataset.gi));
  }
  sel.removeAllRanges();
  if (!gis.length) return;
  suppressClick = true;
  setTimeout(() => { suppressClick = false; }, 0);
  routeSelection(gis);
});

docEl.addEventListener('click', (e) => {
  if (suppressClick) return;
  const el = e.target.closest('.tk');
  if (!el || el.classList.contains('plain')) return;
  const sel = window.getSelection();
  if (sel && !sel.isCollapsed) return;
  toggleWord(el.dataset.base, Number(el.dataset.gi));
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
  routeSelection(gis);
}

docEl.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' || (e.button != null && e.button > 0)) return;
  const el = e.target.closest('.tk');
  if (!el || el.classList.contains('plain')) return;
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

document.addEventListener('keydown', (e) => {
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
function phraseOf(key) {
  for (const p of state.phrases.values()) if (p.text.toLowerCase() === key) return p;
  return null;
}

// 赞：只在本机记一笔，不发请求。踩：把这条打回重做（更强的推理、不吃旧缓存）。
// 重做：清掉这一条的旧结果，带 retry 重新问（更强推理、不吃缓存）
function handleRedo(kind, key) {
  tries.delete(kind === 's' ? 's:' + key : key);
  if (kind === 'w') {
    AI.forced.add(key);
    AI.gloss.delete(key); AI.missG.delete(key);
    askGlossOne(key, contextOf(key), 'bad');
  } else if (kind === 'p') {
    const p = phraseOf(key);
    AI.gloss.delete(key); AI.missG.delete(key);
    askGlossOne(key, p ? contextOfPhrase(p) : '', 'bad');
  } else if (kind === 's') {
    const s = sentenceOf(key);
    AI.grammar.delete(key); AI.missS.delete(key);
    if (s) retryGrammarOnce(s); else { AI.missS.add(key); renderRail(); }
  }
}

function onRailClick(e) {
  const redo = e.target.closest('.redo');
  if (redo) {
    e.stopPropagation();
    handleRedo(redo.dataset.kind, redo.dataset.key);
    return;
  }
  const x = e.target.closest('.x');
  if (x) {
    e.stopPropagation();
    const bag = x.dataset.kind === 'w' ? state.words : x.dataset.kind === 'p' ? state.phrases : state.sentences;
    bag.delete(x.dataset.key);
    forget(x.dataset.kind, x.dataset.key);
    paint(); renderRail();
    return;
  }
  const rw = e.target.closest('.rw');
  if (rw) {
    e.stopPropagation();
    const owner = rw.closest('li.word');
    toggleWord(rw.dataset.rel, null, owner ? owner.dataset.key : null, rw.dataset.g);
    return;
  }
  const li = e.target.closest('li[data-kind]');
  if (li) {
    // 缩略图里点一条：先恢复正常视图（排版会重算），再滚到那一条
    if (railMini) setRailMini(false);
    focusEntry(li.dataset.kind, li.dataset.key);
  }
}

// ---- 档位条：按住拖动选区间，松手才应用（拖的过程只改预览） ----
(() => {
  const hit = $('level-hit');
  if (!hit) return;
  let drag = null;
  const zoneAt = (clientX) => {
    const r = hit.getBoundingClientRect();
    const t = Math.max(0, Math.min(0.9999, (clientX - r.left) / Math.max(1, r.width)));
    return Math.min(4, Math.floor(t * 5));
  };
  hit.addEventListener('pointerdown', (e) => {
    if (!dock.isOpen('level')) return;
    const z = zoneAt(e.clientX);
    drag = { a: z, b: z, x0: e.clientX, moved: false };
    try { hit.setPointerCapture(e.pointerId); } catch { /* 老浏览器没有 */ }
    dock.hold('level', true);
    levelRail.setRange(z, z);
    e.preventDefault();
  });
  hit.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (Math.abs(e.clientX - drag.x0) > 3) drag.moved = true;
    drag.b = zoneAt(e.clientX);
    levelRail.setRange(Math.min(drag.a, drag.b), Math.max(drag.a, drag.b));
  });
  const end = () => {
    if (!drag) return;
    const a = drag.a, b = drag.b, moved = drag.moved;
    drag = null;
    dock.hold('level', false);
    const lo = Math.min(a, b), hi = Math.max(a, b);
    const same = state.bands.size === 1 && state.bands.has(BAND_ORDER[lo]);
    if (!moved && lo === hi && same) applyAuto(new Set()); // 点同一个单档再点一次＝关掉
    else applyAuto(new Set(BAND_ORDER.slice(lo, hi + 1)));
  };
  hit.addEventListener('pointerup', end);
  hit.addEventListener('pointercancel', end);
})();

$('level-clear').addEventListener('click', (e) => { e.stopPropagation(); applyAuto(new Set()); });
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

// 篮子：点一条＝右栏滚到那一条，纸面同时跳过去
$('bk-groups').addEventListener('click', (e) => {
  const chip = e.target.closest('.bk-chip');
  if (!chip) return;
  e.stopPropagation();
  if (railMini) setRailMini(false);
  focusEntry(chip.dataset.kind, chip.dataset.key);
});

// 右栏右上角：正常 / 缩略两种排版来回切，切换即回顶部
const miniBtn = $('rail-mini');
if (miniBtn) miniBtn.addEventListener('click', (e) => { e.stopPropagation(); setRailMini(!railMini); });

// 清单数据：屏幕选完就落成一份纯数据，排版页只认这份数据，不认选词台的 DOM
function buildSheet() {
  const words = [...state.words.values()].map((w) => {
    const s = senseOf(w);
    // 全部义项都带过去：考查编辑器把第 3 条以后的压在灰色里，
    // 纸面默认只印前两条（on 数组），要考哪条由编辑器决定
    let all = s.items;
    if (dict && dict.has(w.base)) {
      const full = dict.senses(w.base, { pos: s.pos || w.pos || null, limit: 99 });
      if (full.items.length) all = full.items;
    }
    return {
      base: w.base,
      pos: s.pos || w.pos || '',
      abbr: s.abbr,
      // 词频档跟着数据一起走：纸面上的 0/1/2/3/* 就靠它
      band: paperBand(w.base),
      items: all,
      on: all.map((_, i) => i < 2),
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
  const phrases = [...state.phrases.values()].map((p) => {
    const k = p.text.toLowerCase();
    const a = AI.gloss.get(k);
    return { text: p.text, zh: a && a.zh ? a.zh : '', ai: Boolean(a && a.zh) };
  });
  const sentences = [...state.sentences.values()].map((s) => ({
    text: s.text,
    zh: AI.tr.get(s.key) || '',
    grammar: AI.grammar.get(s.key) || null,
  }));
  return {
    v: 1,
    createdAt: new Date().toISOString(),
    source: state.doc ? state.doc.text : '',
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
    text: state.doc.text,
    bands: [...state.bands],
    freq: state.freq,
    auto: [...state.auto],
    payload: buildSheet(),
  };
}

function saveDraftNow() {
  if (restoring) return;
  const snap = snapshotDraft();
  if (snap) saveSelectDraft(snap);
}

function queueDraftSave() {
  if (restoring) return;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(saveDraftNow, 400);
}

// 关页面/切到别的页时补存一次，防抖那 400ms 不至于把最后一次点选丢掉
addEventListener('pagehide', saveDraftNow);

// 还原顺序：先分词 → 再摆回档位开关 → 最后用草稿里的清单重建选中集。
// 注意别走 applyAuto：那会按档位把词重新圈一遍，用户离开前特意取消的词又冒出来。
function restoreDraft(draft) {
  boot(draft.text);
  state.bands = new Set(Array.isArray(draft.bands) ? draft.bands : []);
  if (freqSource(draft.freq)) state.freq = draft.freq;
  syncSeg();
  applyPayload(draft.payload, { announce: false, skipBoot: true });
  // auto 集合决定切档时「哪些算手工增删」，跟着一起回来
  state.auto = new Set(Array.isArray(draft.auto) ? draft.auto : []);
  paint();
  renderRail();
}

$('cta').addEventListener('click', () => {
  const w = state.words.size, p = state.phrases.size, s = state.sentences.size;
  if (!w && !p && !s) { tip('先选点东西'); return; }
  saveDraftNow();
  const sheet = buildSheet();
  try {
    sessionStorage.setItem('sheet-v1', JSON.stringify(sheet));
    // 从选词台重新生成，就等于换了一份内容：上一次的考查编辑作废
    sessionStorage.removeItem('exam-v1');
  } catch {
    tip('浏览器存不下这份清单，先少选一些');
    return;
  }
  location.href = '/public/exam.html';
});

function resetFix() {
  fix.busy = false;
  fix.original = '';
  fix.result = '';
  fix.changes = [];
  fix.skip = false;
  const st = $('fix-state');
  st.textContent = '';
  st.classList.remove('err');
  $('fix-undo').hidden = true;
}

function setFixState(text, isErr) {
  const st = $('fix-state');
  st.textContent = text || '';
  st.classList.toggle('err', Boolean(isErr));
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
  $('fix').disabled = true;
  $('ok').disabled = true;
  setFixState('正在纠错…');
  try {
    const r = await callAi({ task: 'correct', text });
    const data = r && r.data;
    if (!data || typeof data.text !== 'string' || !data.text.trim()) throw new Error('模型没有返回可用的文本');
    const before = text;
    const after = data.text.trim();
    fix.original = before;
    fix.result = after;
    fix.changes = Array.isArray(data.changes) ? data.changes : [];
    $('src').value = after;
    $('fix-undo').hidden = after === before;
    setFixState(after === before ? '没发现明显错误' : '已修正 ' + fix.changes.length + ' 处，可撤销');
    return after;
  } catch (err) {
    setFixState(String(err && err.message || err).slice(0, 120), true);
    return null;
  } finally {
    fix.busy = false;
    $('fix').disabled = false;
    $('ok').disabled = false;
  }
}

function openTextDialog() {
  $('src').value = state.doc ? state.doc.text : '';
  resetFix();
  if (AI.configured === false) setFixState('还没配置 AI：不会纠错，直接分析', true);
  else if (AI.configured) setFixState('已配置 AI：点「分析」时会先自动纠错');
  $('dlg').showModal();
}

$('swap').addEventListener('click', openTextDialog);

$('text-help').addEventListener('click', () => {
  const tipEl = $('ocr-tip');
  tipEl.hidden = !tipEl.hidden;
  $('text-help').setAttribute('aria-expanded', String(!tipEl.hidden));
});

$('fix').addEventListener('click', () => correctText($('src').value.trim()));

$('fix-undo').addEventListener('click', () => {
  if (!fix.original) return;
  $('src').value = fix.original;
  fix.result = '';
  fix.changes = [];
  fix.skip = true;
  $('fix-undo').hidden = true;
  setFixState('已撤销，回到原文');
});

$('src').addEventListener('input', () => {
  // 用户一动手改，就不沿用上次的纠错结果；撤销后重新输入也重新允许自动纠错。
  fix.skip = false;
  if (fix.result && $('src').value !== fix.result) {
    fix.result = '';
    fix.changes = [];
    $('fix-undo').hidden = true;
    setFixState('');
  }
});

$('ok').addEventListener('click', async (e) => {
  e.preventDefault();
  if (fix.busy) return;
  let text = $('src').value.trim();
  if (!text) { setFixState('先粘贴一段英文文本', true); $('src').focus(); return; }
  let fixedCount = 0;
  // 已经配了 Key 就自动纠正；用户刚撤销过或已经纠过这段就不重复调用。
  if (AI.configured === null) await aiStatus();
  if (AI.configured && !fix.skip && text.length >= 20 && fix.result !== text) {
    const before = text;
    $('ok').textContent = '纠错中…';
    const after = await correctText(text);
    $('ok').textContent = '分析';
    if (after && after !== before) { fixedCount = (fix.changes || []).length; text = after; }
    if (!after) text = before;
  }
  $('dlg').close();
  boot(text);
  saveDraftNow();
  if (fixedCount) tip('AI 已修正 ' + fixedCount + ' 处，接着选词');
});

function boot(text) {
  state.doc = tokenizeDocument(text, { dict });
  state.words.clear();
  state.phrases.clear();
  state.sentences.clear();
  state.recent = [];
  state.focus = null;
  state.bands = new Set();
  ctxCache.clear();
  usage.tokens = 0; usage.cost = 0; usage.calls = 0; usage.priced = true;
  renderAi();
  syncSeg();
  renderDoc();
  renderRail();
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
    if (gis.length) { state.phrases.set('by the end of', { text: text.slice(pi, pi + 13), gis }); remember('p', 'by the end of'); }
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

const historyDrawer = mountHistoryDrawer({
  onPick(item) { openHistoryItem(item); },
  canKeep: hasSomethingToKeep,
  onCreate(kind) {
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

function hasSomethingToKeep() {
  return state.words.size + state.phrases.size + state.sentences.size > 0;
}

// 「保留并存档」：把选词台这一刻的状态写成一份历史记录，标题跟清单页一致
function archiveCurrent() {
  const payload = buildSheet();
  const rec = saveHistory({ id: draftHistId, title: deriveTitle(payload), payload });
  if (!rec) return null;
  draftHistId = rec.id;
  historyDrawer.setCurrent(rec.id);
  historyDrawer.refresh();
  return rec;
}

function openHistoryItem(item) {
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

// 翻页：先把纸压暗、向左轻转，240ms 后换内容，再从右侧翻回来
function flipTo(fn) {
  const paper = document.querySelector('.paper');
  if (!paper || paper.classList.contains('flip-out') || paper.classList.contains('flip-in')) {
    fn();
    return;
  }
  paper.classList.add('flip-out');
  setTimeout(() => {
    try { fn(); } finally {
      paper.classList.remove('flip-out');
      paper.classList.add('flip-in');
      setTimeout(() => paper.classList.remove('flip-in'), 480);
    }
  }, 240);
}

// 在原文里找回短语位置；带省略号的短语（take … into account）按头尾两段定位
function phraseInDoc(text) {
  const src = state.doc ? state.doc.text : '';
  const hay = src.toLowerCase();
  const raw = String(text || '').trim();
  if (!raw) return null;
  let start = hay.indexOf(raw.toLowerCase());
  let headText = raw;
  let tailText = '';
  if (start < 0 && /…|\.{3}/.test(raw)) {
    const parts = raw.split(/\s*(?:…|\.{3})\s*/).filter(Boolean);
    if (parts.length >= 2) {
      headText = parts[0];
      tailText = parts[parts.length - 1];
      start = hay.indexOf(headText.toLowerCase());
    }
  }
  if (start < 0) return null;
  let end = start + headText.length;
  if (tailText) {
    const t = hay.indexOf(tailText.toLowerCase(), end);
    if (t < 0) return null;
    end = t + tailText.length;
  }
  const gis = [];
  let head = 0;
  let tail = 0;
  for (const t of state.doc.tokens) {
    if (t.end <= start || t.start >= end) continue;
    if (t.kind === 'word') {
      gis.push(t.gi);
      if (tailText) {
        if (t.end <= start + headText.length) head++;
        if (t.start >= end - tailText.length) tail++;
      }
    }
  }
  return gis.length ? { gis, head, tail } : null;
}

// 把一份清单数据装回选词台：原文重新分词，再按 base / 原文片段重建选中态。
// 历史归档和会话草稿都走这里，区别只在「要不要重新分词、要不要提示」。
function applyPayload(payload, { announce = true, skipBoot = false } = {}) {
  if (!payload || !payload.source) { if (announce) tip('这份清单没有原文，打不开'); return false; }
  // 同一页里翻历史，段落/句子的 key 会重复：先清掉上一页的语法与译文，防串页
  AI.grammar.clear();
  AI.tr.clear();
  AI.pendingS.clear();
  AI.pendingT.clear();
  AI.missS.clear();
  AI.missT.clear();
  if (!skipBoot) boot(payload.source);
  // 清单自带词频来源：翻历史或退回草稿时按它恢复，纸面符号与右栏词频行才对得上
  if (freqSource(payload.freq)) state.freq = String(payload.freq);
  syncSeg();

  for (const w of payload.words || []) {
    const base = String(w.base || '').trim();
    if (!base) continue;
    const gis = occurrencesOfBase(base);
    const first = gis.length ? state.doc.tokens[gis[0]] : null;
    const pos = (dict && dict.abbrPos && dict.abbrPos(w.abbr)) || w.pos || (first && first.pos) || '?';
    const via = w.via && w.via.from ? { rel: w.via.rel || 'r', from: String(w.via.from) } : null;
    state.words.set(base, { base, pos, gis, via });
    // 词库查不到、或当初由 AI/手工补的释义，翻回来还得有
    const glossText = Array.isArray(w.items) ? w.items.join('；') : '';
    if (glossText && (w.ai || !(dict && dict.has(base)))) {
      AI.gloss.set(base, { zh: glossText, pos: w.pos || pos || '' });
    }
    if (gis.length) remember('w', base);
  }

  for (const ph of payload.phrases || []) {
    const text = String(ph.text || '').trim();
    if (!text) continue;
    const found = phraseInDoc(text);
    if (!found) continue;
    const key = text.toLowerCase();
    if (ph.zh) AI.gloss.set(key, { zh: String(ph.zh), pos: '' });
    state.phrases.set(key, { text, gis: found.gis, head: found.head, tail: found.tail });
    remember('p', key);
  }

  for (const s of payload.sentences || []) {
    const text = String(s.text || '').trim();
    if (!text) continue;
    let at = state.doc.text.indexOf(text);
    let first = at >= 0 ? state.doc.tokens.find((t) => t.start === at && t.kind === 'word') : null;
    if (!first) {
      // 句子在清单里可能被截断：拿前几个词去正文里对齐
      const keyWords = text.split(/\s+/).slice(0, 6).filter(Boolean);
      const needle = keyWords.join(' ').toLowerCase();
      const idx = needle ? state.doc.text.toLowerCase().indexOf(needle) : -1;
      if (idx >= 0) first = state.doc.tokens.find((t) => t.start === idx && t.kind === 'word');
    }
    if (!first) continue;
    const sent = sentenceAt(first.gi);
    if (!sent) continue;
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

(async () => {
  const q = new URLSearchParams(location.search);
  const text = q.get('text') || '';
  const isNew = q.has('new');
  const showcase = q.get('showcase');
  const histId = q.get('hist') || '';
  visit('select');
  // 抽屉先挂好（历史那颗按钮已经绑上监听），再把按钮搬进左上角的导航栈
  mountPageNav({ active: 'select' });
  // 只有「一个参数都没带」才算退回上一页；带 text/new/showcase/bands 都是要开新内容
  const wantsNew = Boolean(isNew || histId || text || showcase || q.get('bands') || q.get('mode') || q.get('src'));
  if (isNew && !text) clearSelectDraft();
  const draft = wantsNew ? null : loadSelectDraft();
  aiLoad();
  await Promise.all([loadDict(), aiStatus()]);
  // 来源优先级：URL ?src= > 上次用过的 > 默认高考；草稿里的来源在 restoreDraft 里再覆盖一次
  const wantSrc = q.get('src') || readJSON(localStorage, SRC_KEY, '');
  if (freqSource(wantSrc)) state.freq = String(wantSrc);
    syncSeg();
  boot(text || (showcase ? DEMO_TEXT : ''));
  if (draft) {
    // 从考查/清单退回来：原文、选中态、档位、考试词表都按上次的样子还原
    restoring = true;
    try { restoreDraft(draft); } finally { restoring = false; }
    $('tip').textContent = '已回到上次的选词';
  }
  // ?mode=mid 单档；?bands=low,out 多个档位叠加（截图与回归用）
  const pick = (q.get('bands') || q.get('mode') || '').split(',').filter((m) => MODES.has(m));
  if (showcase) seedShowcase();
  if (pick.length) applyAuto(new Set(pick));
  if (histId) {
    // 从考查/清单页点历史条目回来：直接打开那一页，不走草稿
    const item = getHistory(histId);
    if (item && item.payload) {
      restoring = true;
      try { restorePayload(item.payload); } finally { restoring = false; }
      draftHistId = histId;
      historyDrawer.setCurrent(histId);
      queueDraftSave();
    } else {
      $('tip').textContent = '这份记录不在这台设备上了';
    }
  }
  if (!state.doc.tokens.length) {
    $('tip').textContent = '粘贴一段英文文本，开始选词';
    setTimeout(() => { if (!state.doc.tokens.length) openTextDialog(); }, 120);
  }
  setTimeout(() => $('tip').classList.add('hide'), 5200);
})();