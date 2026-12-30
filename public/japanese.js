// 日语精读台：本地分词 + 本地词库 + 可选 AI 讲解 + 本机卡片。
// 默认不联网；只有点「AI 讲解」「AI 纠错」时才调用配置好的模型。
import { buildDocument, classifyRange, sentenceAt, paragraphAt, excerpt } from '/src/japanese/text.js';
import { toHiragana, toRomaji, romajiForToken } from '/src/japanese/romaji.js';
import { analyze as analyzeJapanese, correct as correctJapanese } from '/src/japanese/ai.js';
import { EXAM_DIRECTIONS, examSettings, referenceMeaning, examIssue, clozeParts } from '/src/japanese/exam.js';
import { chatCompletion, activeProvider } from './ai-config.js';
import { readJSON, writeJSON } from './lib/store.js';
import {
  findEntry,
  lookupToken,
  searchDictionary,
  entryHeadword,
  entryReading,
  entryGloss,
  entryChineseGloss,
  entryPos,
  entryBadges,
  tokenPosLabel,
  tokenConjLabel,
} from '/src/japanese/dictionary.js';

const LS_DOC = 'evs-jp-doc-v1';
const LS_WORK = 'evs-jp-work-v1';
const LS_CARDS = 'evs-jp-cards-v1';
const LS_AI = 'evs-jp-ai-v1';
const LS_ANNO = 'evs-jp-anno-v1';
const LS_MINI = 'evs-jp-rail-mini-v1';
const MAX_TEXT = 12000;
const MAX_CARDS = 100;
const MAX_AI = 160;
const AI_LABEL = { word: '词', phrase: '短语', sentence: '句' };

const SAMPLE = [
  '昨日、友達と東京駅で会いました。一緒に映画を見て、夜はラーメンを食べました。',
  '日本語の勉強は難しいですが、毎日少しずつ続けています。先生は、間違えても大丈夫だと言いました。',
  '来週、京都へ旅行に行く予定です。お寺を見たり、写真を撮ったりしたいです。',
].join('\n\n');

const state = {
  doc: null,
  dict: null,
  tokenizer: null,
  loading: true,
  sel: null,
  mode: 'idle',
  entry: null,
  token: null,
  quote: '',
  context: '',
  cards: [],
  lastRangeAt: 0,
  ai: null,
  aiBusy: false,
  aiUsage: null,
  aiCache: {},
  anno: { kana: true, romaji: true },
  picks: { w: new Map(), p: new Map(), s: new Map() },
  checked: new Set(),
  examView: 'edit',
  samplePreview: false,
  railMini: false,
  currentPick: null,
};

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};

const dom = {};
function bindDom() {
  for (const id of [
    'jp-doc', 'jp-wrap', 'jp-sel-layer', 'jp-empty', 'jp-stats', 'jp-sel-status',
    'jp-result', 'jp-hint', 'jp-progress', 'jp-progress-text', 'jp-detail-title',
    'jp-quote', 'jp-quote-text', 'jp-quote-meta', 'jp-save', 'jp-clear',
    'jp-rail', 'jp-rail-mini', 'jp-picks-empty', 'jp-pick-count', 'jp-exam-open',
    'jp-count-w', 'jp-count-p', 'jp-count-s', 'jp-words', 'jp-phrases', 'jp-sentences',
    'jp-detail', 'jp-exam', 'jp-exam-title', 'jp-exam-close', 'jp-exam-summary',
    'jp-exam-list', 'jp-exam-all', 'jp-exam-none', 'jp-exam-print',
    'jp-exam-tools', 'jp-exam-bulk', 'jp-exam-preview',
    'jp-open', 'jp-sample', 'jp-empty-open', 'jp-dlg', 'jp-input', 'jp-dlg-note',
    'jp-dlg-close', 'jp-dlg-cancel', 'jp-dlg-start', 'jp-dlg-sample',
    'jp-lookup', 'jp-lookup-open', 'jp-lookup-close', 'jp-lookup-input',
    'jp-lookup-results', 'jp-lookup-note',
    'jp-cards-open', 'jp-cards-close', 'jp-cards', 'jp-scrim', 'jp-card-list',
    'jp-card-count', 'jp-toast', 'jp-close-sel',
    'jp-ai', 'jp-analyze', 'jp-anno-kana', 'jp-anno-romaji',
    'jp-dlg-correct', 'jp-cards-print', 'jp-print',
  ]) dom[id] = document.getElementById(id);
}

function toast(message) {
  dom['jp-toast'].textContent = message;
  dom['jp-toast'].hidden = false;
  clearTimeout(toast.timer);
  requestAnimationFrame(() => dom['jp-toast'].classList.add('is-on'));
  toast.timer = setTimeout(() => {
    dom['jp-toast'].classList.remove('is-on');
    setTimeout(() => { dom['jp-toast'].hidden = true; }, 200);
  }, 1900);
}

function setProgress(text) {
  if (!dom['jp-progress']) return;
  dom['jp-progress'].hidden = !text;
  if (text) dom['jp-progress-text'].textContent = text;
}

function setLoading(loading) {
  state.loading = loading;
  for (const id of ['jp-open', 'jp-sample', 'jp-empty-open']) {
    if (dom[id]) dom[id].disabled = loading;
  }
}

function readCards() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_CARDS) || '[]');
    return Array.isArray(raw) ? raw.filter((c) => c && c.title).slice(0, MAX_CARDS) : [];
  } catch {
    return [];
  }
}

function writeCards() {
  try { localStorage.setItem(LS_CARDS, JSON.stringify(state.cards.slice(0, MAX_CARDS))); } catch {}
}

function readSavedText() {
  try { return localStorage.getItem(LS_DOC) || ''; } catch { return ''; }
}

function saveWork() {
  if (!state.doc || state.samplePreview) return;
  const picks = allPicks().map(({ start, end, key, exam, aiGloss }) => ({
    start, end, key, exam, aiGloss, checked: state.checked.has(key),
  }));
  if (!writeJSON(localStorage, LS_WORK, { text: state.doc.text, picks })) {
    toast('本地存储不可用，本次修改暂未保存');
  }
}

function restorePicks(picks) {
  if (!Array.isArray(picks)) return;
  for (const saved of picks) {
    if (!saved || !Number.isInteger(saved.start) || !Number.isInteger(saved.end)) continue;
    const info = classifyRange(state.doc, saved.start, saved.end);
    if (info.kind === 'empty' || info.start !== saved.start || info.end !== saved.end) continue;
    const pick = makePick(info, info.kind, state.doc.text.slice(info.start, info.end));
    if (pick.key !== saved.key) continue;
    pick.exam = examSettings(pick, saved.exam);
    if (typeof saved.aiGloss === 'string' && saved.aiGloss) pick.aiGloss = saved.aiGloss;
    pickMap(pick.kind).set(pick.key, pick);
    if (saved.checked) state.checked.add(pick.key);
  }
}

function readAnno() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_ANNO) || 'null');
    if (raw && typeof raw === 'object') {
      return { kana: raw.kana !== false, romaji: raw.romaji !== false };
    }
  } catch {}
  return { kana: true, romaji: true };
}

function applyAnno() {
  const root = document.documentElement;
  root.dataset.jpKana = state.anno.kana ? 'on' : 'off';
  root.dataset.jpRomaji = state.anno.romaji ? 'on' : 'off';
  if (dom['jp-anno-kana']) {
    dom['jp-anno-kana'].classList.toggle('is-on', state.anno.kana);
    dom['jp-anno-kana'].setAttribute('aria-pressed', state.anno.kana ? 'true' : 'false');
  }
  if (dom['jp-anno-romaji']) {
    dom['jp-anno-romaji'].classList.toggle('is-on', state.anno.romaji);
    dom['jp-anno-romaji'].setAttribute('aria-pressed', state.anno.romaji ? 'true' : 'false');
  }
}

function toggleAnno(which) {
  state.anno = { ...state.anno, [which]: !state.anno[which] };
  try { localStorage.setItem(LS_ANNO, JSON.stringify(state.anno)); } catch {}
  applyAnno();
}

function readRailMini() {
  try { return localStorage.getItem(LS_MINI) === '1'; } catch { return false; }
}

function applyRailMini() {
  if (dom['jp-rail']) dom['jp-rail'].classList.toggle('is-mini', state.railMini);
  if (dom['jp-rail-mini']) {
    dom['jp-rail-mini'].setAttribute('aria-pressed', state.railMini ? 'true' : 'false');
    dom['jp-rail-mini'].title = state.railMini ? '展开释义' : '缩略显示';
  }
}

function toggleRailMini() {
  state.railMini = !state.railMini;
  try { localStorage.setItem(LS_MINI, state.railMini ? '1' : '0'); } catch {}
  applyRailMini();
}

function readAiCache() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_AI) || '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch { return {}; }
}

function writeAiCache() {
  const keys = Object.keys(state.aiCache);
  if (keys.length > MAX_AI) {
    for (const key of keys.slice(0, keys.length - MAX_AI)) delete state.aiCache[key];
  }
  try { localStorage.setItem(LS_AI, JSON.stringify(state.aiCache)); } catch {}
}

function aiCacheKey(kind) {
  return [kind || state.mode, state.quote, state.context].join('\n');
}

function setAiBusy(busy) {
  state.aiBusy = busy;
  updateAnalyze();
}

function updateAnalyze() {
  const btn = dom['jp-analyze'];
  if (!btn) return;
  const ready = Boolean(state.sel) && !state.loading && !state.aiBusy;
  btn.disabled = !ready;
  const label = state.mode === 'sentence' ? 'AI 精读' : state.mode === 'phrase' ? 'AI 讲短语' : 'AI 讲解';
  btn.textContent = state.aiBusy ? 'AI 讲解中…' : state.ai ? '重新讲解' : label;
  btn.setAttribute('aria-busy', state.aiBusy ? 'true' : 'false');
}

async function refreshAiBadge() {
  if (!dom['jp-ai']) return;
  if (activeProvider()) {
    dom['jp-ai'].textContent = 'AI · 自备 Key';
    dom['jp-ai'].classList.add('is-ready');
    dom['jp-ai'].title = '解释请求直接发给你在「AI 服务」里配置的服务商';
    return;
  }
  dom['jp-ai'].textContent = '检查 AI…';
  dom['jp-ai'].classList.remove('is-ready');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2600);
  try {
    const res = await fetch('/api/ai/status', { signal: controller.signal });
    const data = await res.json();
    if (data && data.configured) {
      dom['jp-ai'].textContent = 'AI · 云端';
      dom['jp-ai'].classList.add('is-ready');
      dom['jp-ai'].title = '解释请求走本应用的云端接口';
    } else {
      dom['jp-ai'].textContent = 'AI 未配置';
      dom['jp-ai'].title = '还没有可用的 AI 服务，去「AI 服务」加一个 Key';
    }
  } catch {
    dom['jp-ai'].textContent = 'AI 未配置';
    dom['jp-ai'].title = '还没有可用的 AI 服务，去「AI 服务」加一个 Key';
  } finally {
    clearTimeout(timer);
  }
}

function renderCards() {
  dom['jp-card-count'].textContent = String(state.cards.length);
  const list = dom['jp-card-list'];
  list.textContent = '';
  if (!state.cards.length) {
    list.append(el('p', 'jp-drawer-empty', '还没有卡片。点一个词，再点「存为卡片」。'));
    return;
  }
  for (const card of state.cards) {
    const row = el('div', 'jp-card');
    row.dataset.id = String(card.id);
    const open = el('button', 'jp-card-open');
    open.type = 'button';
    const head = el('span', 'jp-card-head');
    const kindLabel = card.kind ? (AI_LABEL[card.kind] || card.kind) : (card.lv || '词');
    head.append(el('strong', '', card.title || card.form || ''), el('span', 'jp-card-kind', kindLabel));
    const reading = el('span', 'jp-card-reading', [card.reading, card.romaji, card.pos].filter(Boolean).join(' · '));
    const gloss = el('span', 'jp-card-gloss', card.gloss || '');
    const quote = el('span', 'jp-card-quote', card.quote || '');
    const date = el('span', 'jp-card-date', card.at ? formatDate(card.at) : '');
    open.append(head, reading, gloss, quote, date);
    open.addEventListener('click', () => openCard(card));
    const del = el('button', 'jp-card-del', '×');
    del.type = 'button';
    del.setAttribute('aria-label', '删除卡片');
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      state.cards = state.cards.filter((c) => c.id !== card.id);
      writeCards();
      renderCards();
      toast('已删除卡片');
    });
    row.append(open, del);
    list.append(row);
  }
}

function openCard(card) {
  closeDrawer();
  const entry = !card.ai ? findEntry(state.dict, card.form) : null;
  if (entry) {
    applyEntry(entry);
    return;
  }
  state.entry = null;
  state.token = null;
  state.sel = null;
  state.currentPick = null;
  state.ai = card.ai || null;
  state.aiUsage = null;
  state.quote = card.quote || card.title || '';
  state.context = card.context || '';
  state.mode = 'card';
  dom['jp-detail-title'].textContent = card.title || '卡片';
  showQuote(state.quote, '卡片 · ' + (card.at ? formatDate(card.at) : ''));
  paintMarks(0, 0);
  renderStoredCard(card);
  dom['jp-clear'].hidden = true;
  dom['jp-save'].hidden = true;
  updateAnalyze();
  openDialog(dom['jp-detail']);
}

function formatDate(ts) {
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, '0');
  return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

function saveCard() {
  const ai = state.ai;
  const entry = state.entry;
  if (!ai && !entry) return;
  const title = (ai && ai.title) || (entry ? entryHeadword(entry) : (state.quote || ''));
  const quote = state.quote || title;
  if (state.cards.some((c) => c.title === title && c.quote === quote)) {
    toast('这张卡片已经存过');
    return;
  }
  const reading = ai ? ai.reading : (entry ? toHiragana(entryReading(entry)) : '');
  const card = {
    id: Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    kind: ai ? ai.kind : 'word',
    form: title,
    title,
    reading: reading || '',
    romaji: ai ? (ai.romaji || '') : (reading ? toRomaji(reading) : ''),
    gloss: ai ? (ai.gloss || ai.translation || ai.meaning || '') : entryGloss(entry),
    pos: ai ? (ai.pos || '') : entryPos(entry),
    lv: entry ? (entry.lv || '') : '',
    quote,
    context: state.context || '',
    at: Date.now(),
    ai: ai ? compactAi(ai) : null,
  };
  state.cards.unshift(card);
  state.cards = state.cards.slice(0, MAX_CARDS);
  writeCards();
  renderCards();
  toast('已存为卡片');
}

function openDrawer() {
  dom['jp-scrim'].hidden = false;
  dom['jp-cards'].hidden = false;
  renderCards();
  dom['jp-cards-close'].focus();
}
function closeDrawer() {
  dom['jp-scrim'].hidden = true;
  dom['jp-cards'].hidden = true;
}

function showQuote(text, meta) {
  dom['jp-quote-text'].textContent = text;
  dom['jp-quote-meta'].textContent = meta;
  dom['jp-quote'].hidden = false;
}

function hideQuote() {
  dom['jp-quote'].hidden = true;
  dom['jp-quote-text'].textContent = '';
  dom['jp-quote-meta'].textContent = '';
}

function resetDetail(message, opts = {}) {
  state.sel = null;
  state.mode = 'idle';
  state.entry = null;
  state.token = null;
  state.quote = '';
  state.context = '';
  state.ai = null;
  state.aiUsage = null;
  state.currentPick = null;
  dom['jp-detail-title'].textContent = '选中一处';
  hideQuote();
  dom['jp-result'].textContent = '';
  dom['jp-result'].append(el('p', 'jp-hint', message || '点正文里的词加入清单，或点右边清单行看详情。'));
  dom['jp-save'].hidden = true;
  dom['jp-clear'].hidden = true;
  dom['jp-sel-status'].textContent = state.doc ? '未选中' : '未载入文本';
  updateAnalyze();
  dom['jp-doc'].querySelectorAll('.jp-tok.is-active').forEach((t) => t.classList.remove('is-active'));
  paintMarks(0, 0);
  if (opts.close) closeDialog(dom['jp-detail']);
}

function showResultLoading(text) {
  dom['jp-result'].textContent = '';
  const wrap = el('div', 'jp-progress');
  wrap.append(el('span', 'jp-spinner'), el('span', '', text));
  wrap.firstChild.setAttribute('aria-hidden', 'true');
  dom['jp-result'].append(wrap);
}

function setText(raw, opts = {}) {
  const text = String(raw || '').slice(0, MAX_TEXT);
  if (!text.trim()) {
    state.doc = null;
    dom['jp-doc'].textContent = '';
    dom['jp-empty'].hidden = false;
    dom['jp-stats'].textContent = '';
    clearPicks();
    renderPicks();
    resetDetail('贴一段日语，或点「看示例」。', { close: true });
    return;
  }
  if (!state.tokenizer) {
    toast('分词器还没准备好');
    return;
  }
  let doc;
  try {
    doc = buildDocument(text, state.tokenizer);
  } catch (err) {
    console.error(err);
    toast('分词失败，请换一段文本试试');
    return;
  }
  if (state.samplePreview && opts.persist !== false) {
    state.samplePreview = false;
    const url = new URL(location.href);
    url.searchParams.delete('sample');
    history.replaceState(null, '', url);
  }
  if (state.doc?.text === doc.text) {
    if (opts.persist !== false) saveWork();
    return;
  }
  state.doc = doc;
  dom['jp-empty'].hidden = true;
  const s = state.doc.stats;
  dom['jp-stats'].textContent = s.chars + ' 字 · ' + s.paragraphs + ' 段 · ' + s.sentences + ' 句 · ' + s.words + ' 词';
  clearPicks();
  restorePicks(opts.picks);
  renderDoc();
  paintPicked();
  renderPicks();
  resetDetail('点词加入清单，或拖选短语和句子。', { close: true });
  if (opts.persist !== false) saveWork();
}

function renderDoc() {
  const doc = dom['jp-doc'];
  doc.textContent = '';
  const frag = document.createDocumentFragment();
  for (const p of state.doc.paragraphs) {
    const pel = el('p');
    pel.dataset.s = String(p.start);
    pel.dataset.e = String(p.end);
    for (const t of state.doc.tokens) {
      if (t.start < p.start || t.end > p.end) continue;
      const span = el('span', t.kind === 'word' ? 'jp-tok' : t.kind === 'punct' ? 'jp-punct' : '');
      span.dataset.s = String(t.start);
      span.dataset.e = String(t.end);
      if (t.kind !== 'word') {
        span.textContent = t.surface;
      } else {
        const entry = lookupToken(state.dict, t);
        const reading = toHiragana(t.reading);
        const romaji = romajiForToken(t);
        const base = el('span', 'jp-base', t.surface);
        span.append(base);
        if (reading && reading !== t.surface) {
          const ruby = document.createElement('ruby');
          ruby.className = 'jp-ruby';
          const rt = document.createElement('rt');
          rt.className = 'jp-rt';
          rt.textContent = reading;
          ruby.append(base, rt);
          span.replaceChildren(ruby);
        }
        span.title = [t.surface, reading, romaji, entry ? entryGloss(entry).slice(0, 36) : '未收录'].filter(Boolean).join(' · ');
      }
      pel.append(span);
    }
    frag.append(pel);
  }
  doc.append(frag);
}

function absoluteOffset(node, offset) {
  const elem = node && node.nodeType === 1 ? node : node && node.parentElement;
  const span = elem && elem.closest ? elem.closest('[data-s]') : null;
  if (!span || !dom['jp-doc'].contains(span)) return null;
  return Number(span.dataset.s) + offset;
}

function firstBaseText(node) {
  const base = node && node.querySelector ? node.querySelector('.jp-base') : null;
  return (base && base.firstChild) || (node && node.firstChild) || null;
}

function lastBaseText(node) {
  const base = node && node.querySelector ? node.querySelector('.jp-base') : null;
  return (base && base.lastChild) || (node && node.lastChild) || null;
}

function rangeFromOffsets(start, end) {
  const spans = [...dom['jp-doc'].querySelectorAll('p > [data-s]')].filter((s) => {
    const a = Number(s.dataset.s);
    const b = Number(s.dataset.e);
    return b > start && a < end;
  });
  if (!spans.length) return null;
  const first = spans[0];
  const last = spans[spans.length - 1];
  const firstText = firstBaseText(first);
  const lastText = lastBaseText(last);
  if (!firstText || !lastText) return null;
  const range = document.createRange();
  range.setStart(firstText, Math.max(0, Math.min(firstText.length, start - Number(first.dataset.s))));
  range.setEnd(lastText, Math.max(0, Math.min(lastText.length, end - Number(last.dataset.s))));
  return range;
}

function paintMarks(start, end) {
  const layer = dom['jp-sel-layer'];
  layer.textContent = '';
  dom['jp-doc'].querySelectorAll('.jp-tok.is-active').forEach((t) => t.classList.remove('is-active'));
  if (!end || end <= start) return;
  const range = rangeFromOffsets(start, end);
  if (!range) return;
  const wrapRect = dom['jp-wrap'].getBoundingClientRect();
  for (const rect of range.getClientRects()) {
    if (rect.width < 1 || rect.height < 1) continue;
    const mark = el('div', 'jp-mark');
    mark.style.left = (rect.left - wrapRect.left) + 'px';
    mark.style.top = (rect.top - wrapRect.top) + 'px';
    mark.style.width = rect.width + 'px';
    mark.style.height = rect.height + 'px';
    layer.append(mark);
  }
  for (const span of dom['jp-doc'].querySelectorAll('.jp-tok')) {
    const a = Number(span.dataset.s);
    const b = Number(span.dataset.e);
    if (b > start && a < end) span.classList.add('is-active');
  }
}

function readSelection() {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
  const range = sel.getRangeAt(0);
  if (!dom['jp-doc'].contains(range.commonAncestorContainer)) return;
  const start = absoluteOffset(range.startContainer, range.startOffset);
  const end = absoluteOffset(range.endContainer, range.endOffset);
  if (start == null || end == null || end <= start) return;
  const plain = state.doc ? state.doc.text.slice(start, end).trim() : '';
  if (!plain) return;
  state.lastRangeAt = Date.now();
  sel.removeAllRanges();
  applyRange(start, end);
}

function metaFor(start, kind) {
  const p = paragraphAt(state.doc, start);
  const s = sentenceAt(state.doc, start);
  const pi = p ? state.doc.paragraphs.indexOf(p) + 1 : 0;
  const si = s ? state.doc.sentences.indexOf(s) + 1 : 0;
  const label = kind === 'sentence' ? '句' : kind === 'phrase' ? '短语' : '词';
  return '第 ' + pi + ' 段 · 第 ' + si + ' 句 · ' + label;
}

function shortGloss(text, limit = 84) {
  const flat = String(text || '').replace(/\s+/g, ' ').trim();
  return flat.length > limit ? flat.slice(0, limit) + '…' : flat;
}

function posClass(pos, token) {
  const text = String(pos || '');
  const detail = String((token && token.posDetail) || '');
  if (/代名詞|代名词|代词/.test(detail + text)) return 'pron';
  if (/形容詞|形容動詞|形容词|形容动词/.test(text)) return 'adj';
  if (/名詞|名词/.test(text)) return 'n';
  if (/動詞|动词/.test(text)) return 'v';
  if (/副詞|副词/.test(text)) return 'adv';
  if (!text) return 'x';
  return 'other';
}

function makePick(info, kind, quote) {
  const words = info.words || [];
  const token = kind === 'word' && words.length === 1 ? words[0] : null;
  const pickKind = kind === 'word' ? 'w' : kind === 'sentence' ? 's' : 'p';
  const key = pickKind + ':' + (token ? (token.basic || token.surface) : quote);
  let reading = '';
  let romaji = '';
  if (token) {
    reading = toHiragana(token.reading);
    romaji = romajiForToken(token);
  } else {
    reading = words.map((w) => toHiragana(w.reading)).filter(Boolean).join(' ');
    romaji = words.map((w) => romajiForToken(w)).filter(Boolean).join(' ');
    if (pickKind === 's') romaji = romaji.slice(0, 140);
  }
  const entry = token ? lookupToken(state.dict, token) : null;
  // 短语和句子不把每个词的释义硬拼成一句：那不是短语/句子的意思。
  // 行里先显示「待补释义 / 逐词拆解」，点开详情用 AI 讲解后再回填语境义。
  const pos = token ? tokenPosLabel(token) : '';
  const sent = sentenceAt(state.doc, info.start);
  const sentenceNo = sent ? state.doc.sentences.indexOf(sent) + 1 : 0;
  const pick = {
    kind: pickKind,
    wordKind: kind,
    key,
    surface: token ? token.surface : quote,
    text: quote,
    basic: token ? token.basic : '',
    reading,
    romaji,
    pos,
    posClass: posClass(pos, token),
    gloss: shortGloss(entryGloss(entry)) || '未收录',
    referenceGloss: entryChineseGloss(entry),
    aiGloss: meaningFromAnalysis(pickKind, state.aiCache[[kind, quote, sent?.text || ''].join('\n')]?.data),
    sentenceNo,
    first: info.start,
    start: info.start,
    end: info.end,
    count: 1,
    token,
    words,
  };
  pick.exam = examSettings(pick);
  return pick;
}

function meaningFromAnalysis(kind, data) {
  if (!data) return '';
  if (kind === 's') return data.translation || '';
  return data.meaning || data.gloss || data.translation || '';
}

const PICK_GROUPS = [
  ['w', 'jp-words', 'jp-count-w', '点文中的词'],
  ['p', 'jp-phrases', 'jp-count-p', '拖选 2–4 个词'],
  ['s', 'jp-sentences', 'jp-count-s', '拖选整句'],
];

function pickMap(kind) {
  return state.picks[kind] || state.picks.w;
}

function allPicks() {
  return PICK_GROUPS.flatMap(([kind]) => [...pickMap(kind).values()].sort((a, b) => a.first - b.first));
}

function paintPicked() {
  const ranges = [];
  for (const map of Object.values(state.picks)) {
    for (const pick of map.values()) ranges.push([pick.start, pick.end]);
  }
  dom['jp-doc'].querySelectorAll('.jp-tok').forEach((span) => {
    const a = Number(span.dataset.s);
    const b = Number(span.dataset.e);
    span.classList.toggle('is-picked', ranges.some(([s, e]) => b > s && a < e));
  });
}

function openDetail(kind, key) {
  const pick = pickMap(kind).get(key);
  if (!pick) return;
  state.currentPick = pick;
  state.lastRangeAt = Date.now();
  state.sel = { start: pick.start, end: pick.end, text: pick.text, kind: pick.wordKind };
  state.quote = pick.text;
  state.context = sentenceAt(state.doc, pick.start)?.text || '';
  state.ai = null;
  state.aiUsage = null;
  if (pick.kind === 'w') {
    state.token = pick.token;
    state.entry = lookupToken(state.dict, pick.token);
    state.mode = 'word';
    dom['jp-detail-title'].textContent = '词条';
    dom['jp-save'].hidden = !state.entry;
    renderWord(pick.token, state.entry);
  } else {
    state.token = null;
    state.entry = null;
    state.mode = pick.kind === 's' ? 'sentence' : 'phrase';
    dom['jp-detail-title'].textContent = pick.kind === 's' ? '句子' : '短语';
    dom['jp-save'].hidden = true;
    renderBreakdown(pick.words, state.mode);
  }
  showQuote(pick.text, metaFor(pick.start, pick.wordKind));
  paintMarks(pick.start, pick.end);
  dom['jp-clear'].hidden = false;
  dom['jp-sel-status'].textContent = metaFor(pick.start, pick.wordKind);
  updateAnalyze();
  openDialog(dom['jp-detail']);
}

function removeCurrentPick() {
  const pick = state.currentPick;
  if (!pick) {
    resetDetail('', { close: true });
    return;
  }
  pickMap(pick.kind).delete(pick.key);
  state.checked.delete(pick.key);
  saveWork();
  renderPicks();
  paintPicked();
  resetDetail('已移出清单', { close: true });
  toast('已移出清单');
}

function applyRange(start, end, opts = {}) {
  if (!state.doc) return;
  const info = classifyRange(state.doc, start, end);
  if (info.kind === 'empty') {
    toast('这里没有可选的词');
    return;
  }
  const kind = opts.kind || info.kind;
  const quote = state.doc.text.slice(info.start, info.end);
  const pick = makePick(info, kind, quote);
  const map = pickMap(pick.kind);
  state.lastRangeAt = Date.now();
  if (map.has(pick.key)) {
    map.delete(pick.key);
    state.checked.delete(pick.key);
    saveWork();
    if (state.currentPick && state.currentPick.key === pick.key) {
      resetDetail('已移出清单', { close: true });
    }
    renderPicks();
    paintPicked();
    toast(pick.kind === 'w' ? '已移出单词' : pick.kind === 's' ? '已移出句子' : '已移出短语');
    return;
  }
  map.set(pick.key, pick);
  state.checked.add(pick.key);
  saveWork();
  renderPicks();
  paintPicked();
  toast(pick.kind === 'w' ? '已加入单词' : pick.kind === 's' ? '已加入句子' : '已加入短语');
}

function renderPicks() {
  if (!dom['jp-words']) return;
  let total = 0;
  for (const [kind, listId, countId, emptyText] of PICK_GROUPS) {
    const map = pickMap(kind);
    const list = dom[listId];
    list.textContent = '';
    const picks = [...map.values()].sort((a, b) => a.first - b.first || a.text.localeCompare(b.text));
    dom[countId].textContent = String(picks.length);
    total += picks.length;
    if (!picks.length) {
      list.append(el('p', 'jp-pick-empty', emptyText));
      continue;
    }
    for (const pick of picks) {
      const row = el('div', 'jp-pick');
      row.dataset.key = pick.key;
      row.dataset.kind = pick.kind;
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.className = 'jp-pick-check';
      check.checked = state.checked.has(pick.key);
      check.setAttribute('aria-label', '勾选 ' + (pick.kind === 'w' ? pick.surface : pick.text));
      check.addEventListener('change', () => {
        if (check.checked) state.checked.add(pick.key);
        else state.checked.delete(pick.key);
        saveWork();
        updatePickCount();
      });
      const main = el('button', 'jp-pick-main');
      main.type = 'button';
      const word = el('span', 'jp-pick-word', pick.kind === 'w' ? pick.surface : pick.text);
      const sub = el('span', 'jp-pick-sub');
      const gloss = el('span', 'jp-pick-gloss');
      if (pick.kind === 'w') {
        if (pick.reading) sub.append(el('span', 'jp-pick-reading', pick.reading));
        if (pick.romaji) sub.append(el('span', 'jp-pick-romaji', pick.romaji));
        if (pick.pos) gloss.append(el('b', 'jp-pos pc-' + pick.posClass, pick.pos));
        gloss.append(document.createTextNode((pick.pos ? ' ' : '') + pick.gloss));
      } else if (pick.kind === 'p') {
        gloss.textContent = shortGloss(pick.aiGloss, 96) || '待补释义';
        if (!pick.aiGloss) gloss.classList.add('is-empty');
      } else {
        word.classList.add('jp-pick-sentence');
        gloss.classList.add('jp-pick-sentence-note');
        gloss.textContent = (pick.sentenceNo ? '第 ' + pick.sentenceNo + ' 句 · ' : '') + (shortGloss(pick.aiGloss, 96) || '逐词拆解');
      }
      main.append(word);
      if (pick.kind === 'w') main.append(sub);
      main.append(gloss);
      main.addEventListener('click', () => openDetail(pick.kind, pick.key));
      const del = el('button', 'jp-pick-x', '×');
      del.type = 'button';
      del.setAttribute('aria-label', '移出 ' + (pick.kind === 'w' ? pick.surface : pick.text));
      del.addEventListener('click', () => {
        map.delete(pick.key);
        state.checked.delete(pick.key);
        saveWork();
        renderPicks();
        paintPicked();
        if (state.currentPick && state.currentPick.key === pick.key) {
          resetDetail('已移出清单', { close: true });
        }
      });
      row.append(check, main, del);
      list.append(row);
    }
  }
  updatePickCount(total);
}

function updatePickCount(total = Object.values(state.picks).reduce((sum, map) => sum + map.size, 0)) {
  dom['jp-picks-empty'].hidden = total > 0;
  dom['jp-pick-count'].textContent = '已选 ' + total + ' · 勾选 ' + state.checked.size;
  dom['jp-exam-open'].disabled = total === 0;
  dom['jp-sel-status'].textContent = state.doc ? (total ? '已选 ' + total + ' · 勾选 ' + state.checked.size : '未选中') : '未载入文本';
}

function checkedPicks() {
  return allPicks().filter((pick) => state.checked.has(pick.key));
}

function setExamView(view) {
  state.examView = view;
  const editing = view === 'edit';
  for (const button of dom['jp-exam'].querySelectorAll('[data-exam-view]')) {
    const active = button.dataset.examView === view;
    button.classList.toggle('is-on', active);
    button.setAttribute('aria-pressed', String(active));
  }
  dom['jp-exam-tools'].hidden = !editing;
  dom['jp-exam-list'].hidden = !editing;
  dom['jp-exam-preview'].hidden = editing;
  dom['jp-exam-print'].hidden = editing;
  if (!editing) {
    buildExamSheet(dom['jp-exam-preview'], view);
    dom['jp-exam-preview'].scrollTop = 0;
  }
  updateExamSummary();
}

function updateExamSummary() {
  const picks = checkedPicks();
  const issues = picks.filter(examIssue).length;
  const count = '已勾选 ' + picks.length + ' 条';
  const note = issues ? ' · ' + issues + ' 条需补充中文提示或标记挖空词，完成后可预览默写清单。' : '';
  dom['jp-exam-summary'].textContent = count + (state.examView === 'edit' ? note : '');
  dom['jp-exam'].querySelector('[data-exam-view="study"]').disabled = !picks.length;
  dom['jp-exam'].querySelector('[data-exam-view="dictation"]').disabled = !picks.length || issues > 0;
  dom['jp-exam-bulk'].disabled = !picks.length;
}

function editExamRow(pick) {
  const row = el('div', 'jp-exam-row');
  const check = el('input', 'jp-exam-check');
  check.type = 'checkbox';
  check.checked = state.checked.has(pick.key);
  check.setAttribute('aria-label', '勾选 ' + pick.text);
  check.addEventListener('change', () => {
    if (check.checked) state.checked.add(pick.key);
    else state.checked.delete(pick.key);
    saveWork();
    renderPicks();
    updateExamSummary();
  });

  const body = el('div', 'jp-exam-body');
  const source = el('p', 'jp-exam-word', pick.kind === 'w' ? pick.surface : pick.text);
  source.lang = 'ja';
  body.append(source);
  if (pick.kind === 'w') {
    const reading = annoLine(pick.reading, pick.romaji);
    if (reading) body.append(el('p', 'jp-exam-sub', reading));
  }

  const fields = el('div', 'jp-exam-fields');
  const directionLabel = el('label', 'jp-exam-field', '题型');
  const direction = el('select', 'jp-exam-select');
  for (const [value, label] of EXAM_DIRECTIONS) {
    if (value === 'cloze' && pick.kind !== 's') continue;
    const option = el('option', '', label);
    option.value = value;
    direction.append(option);
  }
  direction.value = pick.exam.direction;
  directionLabel.append(direction);

  const meaningLabel = el('label', 'jp-exam-field jp-exam-meaning', pick.kind === 's' ? '参考译文' : '中文释义');
  const meaning = el('input', 'jp-exam-select');
  meaning.type = 'text';
  meaning.maxLength = 500;
  meaning.value = pick.exam.meaning;
  meaning.placeholder = pick.aiGloss || pick.referenceGloss || '填写中文提示或参考答案';
  meaningLabel.append(meaning);
  fields.append(directionLabel, meaningLabel);
  body.append(fields);

  const tokens = el('div', 'jp-exam-tokens');
  tokens.setAttribute('role', 'group');
  tokens.setAttribute('aria-label', '选择挖空词');
  if (pick.kind === 's') {
    tokens.append(el('span', 'jp-exam-sub', '点词挖空'));
    for (const [index, token] of pick.words.entries()) {
      const button = el('button', 'jp-toggle', token.surface);
      button.type = 'button';
      button.lang = 'ja';
      button.setAttribute('aria-label', token.surface + ' · 第 ' + (index + 1) + ' 个词');
      const paint = () => {
        const marked = pick.exam.marks.includes(token.start);
        button.classList.toggle('is-on', marked);
        button.setAttribute('aria-pressed', String(marked));
      };
      paint();
      button.addEventListener('click', () => {
        pick.exam.marks = pick.exam.marks.includes(token.start)
          ? pick.exam.marks.filter((offset) => offset !== token.start)
          : [...pick.exam.marks, token.start];
        paint();
        update();
      });
      tokens.append(button);
    }
    body.append(tokens);
  }
  tokens.hidden = pick.exam.direction !== 'cloze';

  const issue = el('p', 'jp-exam-issue', examIssue(pick));
  issue.hidden = !issue.textContent;
  body.append(issue);
  function update() {
    issue.textContent = examIssue(pick);
    issue.hidden = !issue.textContent;
    saveWork();
    updateExamSummary();
  }
  direction.addEventListener('change', () => {
    pick.exam.direction = direction.value;
    tokens.hidden = direction.value !== 'cloze';
    update();
  });
  meaning.addEventListener('input', () => {
    pick.exam.meaning = meaning.value;
    update();
  });
  row.append(check, body);
  return row;
}

function renderExam() {
  const list = dom['jp-exam-list'];
  list.replaceChildren();
  for (const [kind] of PICK_GROUPS) {
    const picks = [...pickMap(kind).values()].sort((a, b) => a.first - b.first);
    if (!picks.length) continue;
    const sec = el('section', 'jp-exam-sec');
    const head = el('h3', 'jp-exam-sec-title', EXAM_GROUPS[kind]);
    head.append(el('span', 'jp-exam-sec-count', String(picks.length)));
    sec.append(head);
    for (const pick of picks) sec.append(editExamRow(pick));
    list.append(sec);
  }
  updateExamSummary();
}

function openExam() {
  renderExam();
  setExamView('edit');
  openDialog(dom['jp-exam']);
}

const EXAM_GROUPS = { w: 'Words', p: 'Phrases', s: 'Sentences' };

function buildExamSheet(box, view) {
  const picks = checkedPicks();
  const dictation = view === 'dictation';
  const title = dictation ? '日语默写清单' : '日语背诵清单';
  const head = el('header', 'jp-print-head');
  head.append(el('h3', 'jp-print-title', title));
  head.append(el('p', 'jp-print-meta', picks.length + ' 条 · ' + new Date().toLocaleDateString('zh-CN')
    + (dictation ? ' · 姓名 ________' : '')));
  box.replaceChildren(head);

  const columns = el('div', 'jp-print-columns');
  let index = 0;
  for (const [kind, label] of Object.entries(EXAM_GROUPS)) {
    const group = picks.filter((pick) => pick.kind === kind);
    if (!group.length) continue;
    columns.append(el('h4', 'jp-print-sec', label));
    for (const pick of group) {
      index++;
      const item = el('article', 'jp-print-exam-item');
      const source = pick.kind === 'w' ? pick.surface : pick.text;
      const meaning = referenceMeaning(pick);
      const reverse = dictation && pick.exam.direction === 'zh-jp';
      const cloze = dictation && pick.exam.direction === 'cloze';
      const question = el('p', 'jp-print-q', index + '. ');
      const prompt = el('span', '', reverse ? meaning : cloze ? null : source);
      if (!reverse) prompt.lang = 'ja';
      if (cloze) {
        for (const part of clozeParts(pick)) {
          if (part.blank) {
            const blank = el('span', 'jp-print-blank', '＿＿＿');
            blank.setAttribute('aria-label', '填空');
            prompt.append(blank);
          } else prompt.append(document.createTextNode(part.text));
        }
      }
      question.append(prompt);
      item.append(question);
      if (dictation) {
        if (!cloze) {
          const answer = reverse ? '日文' : kind === 'w' ? '假名与释义' : kind === 'p' ? '释义' : '译文';
          item.append(el('p', 'jp-print-answer-line', answer + ' ____________________'));
        }
      } else {
        const reading = kind === 'w' ? annoLine(pick.reading, pick.romaji) : '';
        if (reading) item.append(el('p', 'jp-print-anno', reading));
        item.append(el('p', 'jp-print-gloss', meaning || (kind === 's' ? '待补译文' : '待补释义')));
      }
      columns.append(item);
    }
  }
  box.append(columns);
}

function printExam() {
  const picks = checkedPicks();
  if (!picks.length || state.examView === 'edit') return;
  if (state.examView === 'dictation' && picks.some(examIssue)) return;
  buildExamSheet(dom['jp-print'], state.examView);
  printPreparedSheet();
}

function clearPicks() {
  for (const map of Object.values(state.picks)) map.clear();
  state.checked.clear();
  state.currentPick = null;
}

function renderWord(token, entry) {
  const result = dom['jp-result'];
  result.textContent = '';
  const head = el('div', 'jp-entry-head');
  const title = el('h3', 'jp-entry-title', token ? token.surface : entryHeadword(entry));
  const reading = token ? toHiragana(token.reading) : toHiragana(entryReading(entry));
  head.append(title);
  if (reading) head.append(el('p', 'jp-entry-reading', annoLine(reading, toRomaji(reading))));
  const badges = el('div', 'jp-badges');
  for (const b of entryBadges(entry)) {
    const span = el('span', b.startsWith('N') ? 'is-jlpt' : '', b);
    badges.append(span);
  }
  if (badges.childNodes.length) head.append(badges);
  result.append(head);

  if (entry) {
    result.append(el('p', 'jp-entry-gloss', entryGloss(entry)));
    const en = (entry.e || []).slice(0, 3).join('; ');
    if (en) result.append(el('p', 'jp-entry-en', en));
    const forms = entryForms(entry);
    if (forms) result.append(el('p', 'jp-entry-forms', forms));
    const detail = el('div', 'jp-detail');
    const rows = [];
    if (entryPos(entry)) rows.push(['词性', entryPos(entry)]);
    if (token) {
      const pos = [tokenPosLabel(token), tokenConjLabel(token)].filter(Boolean).join(' · ');
      if (pos) rows.push(['活用', pos]);
      if (token.basic && token.basic !== token.surface) rows.push(['辞书形', token.basic]);
    }
    if (entry.a) rows.push(['音调', entry.a]);
    for (const [label, text] of rows) {
      const row = el('div', 'jp-detail-row');
      row.append(el('span', 'jp-detail-label', label), el('span', 'jp-detail-text', text));
      detail.append(row);
    }
    if (detail.childNodes.length) result.append(detail);
  } else {
    result.append(el('p', 'jp-entry-gloss', '本机词库未收录这个词。'));
    const detail = el('div', 'jp-detail');
    for (const [label, text] of [
      ['词形', token ? token.surface : ''],
      ['辞书形', token ? token.basic : ''],
      ['词性', token ? tokenPosLabel(token) : ''],
    ]) {
      if (!text) continue;
      const row = el('div', 'jp-detail-row');
      row.append(el('span', 'jp-detail-label', label), el('span', 'jp-detail-text', text));
      detail.append(row);
    }
    result.append(detail);
    result.append(el('p', 'jp-hint', '可能是人名、专名或新词。可以换辞书形，或点右上角「查词」在词库里找。'));
  }

  const sentence = token ? sentenceAt(state.doc, token.start) : null;
  if (sentence && token) {
    const context = el('div', 'jp-context');
    const before = sentence.text.slice(0, token.start - sentence.start);
    const mid = sentence.text.slice(token.start - sentence.start, token.end - sentence.start);
    const after = sentence.text.slice(token.end - sentence.start);
    context.append(document.createTextNode(before), el('b', '', mid), document.createTextNode(after));
    result.append(el('h4', 'jp-section-title', '在句子里'));
    result.append(context);
  }
}

function entryForms(entry) {
  const head = entryHeadword(entry);
  const reading = entryReading(entry);
  const others = [...(entry.k || []), ...(entry.r || [])].filter((x) => x && x !== head && x !== reading);
  const uniq = [...new Set(others)].slice(0, 6);
  if (!uniq.length) return '';
  return '其他写法 / 读音：' + uniq.join('、');
}

function renderBreakdown(words, kind) {
  const result = dom['jp-result'];
  result.textContent = '';
  const title = kind === 'sentence' ? '逐词拆解' : '短语拆解';
  result.append(el('h3', 'jp-entry-title', title));
  const known = words.filter((w) => lookupToken(state.dict, w)).length;
  result.append(el('p', 'jp-analysis-meta', words.length + ' 个词 · 词库收录 ' + known + ' 个'));
  if (!words.length) {
    result.append(el('p', 'jp-hint', '没有识别出词。'));
    return;
  }
  const list = el('div', 'jp-breakdown');
  for (const token of words) {
    const entry = lookupToken(state.dict, token);
    const row = el('div', 'jp-token-row');
    const surface = el('span', 'jp-token-surface', token.surface);
    const reading = el('span', 'jp-token-reading');
    const kana = toHiragana(token.reading);
    const romaji = romajiForToken(token);
    reading.append(el('span', 'jp-token-kana', kana || '—'));
    if (romaji) reading.append(el('span', 'jp-romaji', romaji));
    const gloss = el('span', 'jp-token-gloss' + (entry ? '' : ' is-missing'), entry ? entryGloss(entry) : '未收录');
    row.append(surface, reading, gloss);
    if (entry && token.basic && token.basic !== token.surface) {
      row.append(el('span', 'jp-token-note', '辞书形 ' + token.basic + ' · ' + tokenPosLabel(token)));
    } else if (token.pos) {
      row.append(el('span', 'jp-token-note', [tokenPosLabel(token), tokenConjLabel(token)].filter(Boolean).join(' · ')));
    }
    list.append(row);
  }
  result.append(list);
  result.append(el('p', 'jp-breakdown-summary', '逐词结果来自本机词库；助词、助动词的释义按词典条目显示，不代替语法讲解。'));
}

function annoLine(reading, romaji) {
  return [reading, romaji].filter(Boolean).join(' · ');
}

function aiSection(title) {
  const wrap = el('div', 'jp-ai-section');
  wrap.append(el('h4', 'jp-section-title', title));
  return wrap;
}

function aiTags(label, items) {
  if (!Array.isArray(items) || !items.length) return null;
  const wrap = el('div', 'jp-ai-tags');
  wrap.append(el('span', 'jp-ai-tags-label', label));
  for (const item of items) wrap.append(el('span', 'jp-tag', item));
  return wrap;
}

function aiUsageText(usage) {
  if (!usage || typeof usage !== 'object') return '';
  const input = Number(usage.promptTokens ?? usage.prompt_tokens ?? 0);
  const output = Number(usage.completionTokens ?? usage.completion_tokens ?? 0);
  if (!input && !output) return '';
  return '本次 ' + (input + output).toLocaleString('zh-CN') + ' tokens（输入 ' + input.toLocaleString('zh-CN') + ' / 输出 ' + output.toLocaleString('zh-CN') + '）';
}

function renderAiAnalysis(result, opts = {}) {
  const data = result && result.data ? result.data : result;
  if (!data) return;
  if (result && result.data) {
    state.ai = data;
    state.aiUsage = result.usage || state.aiUsage;
  }
  const usage = opts.usage || state.aiUsage || (result && result.usage) || null;
  const box = dom['jp-result'];
  box.textContent = '';

  const head = el('div', 'jp-entry-head');
  const title = el('h3', 'jp-entry-title', data.title || data.quote || '');
  head.append(title);
  const readingLine = annoLine(data.reading, data.romaji);
  if (readingLine) head.append(el('p', 'jp-entry-reading', readingLine));
  const meta = [data.pos, AI_LABEL[data.kind]].filter(Boolean).join(' · ');
  if (meta) head.append(el('p', 'jp-analysis-meta', meta));
  box.append(head);

  if (data.gloss) box.append(el('p', 'jp-entry-gloss', data.gloss));
  if (data.meaning) {
    const sec = aiSection('语境义');
    sec.append(el('p', 'jp-ai-text', data.meaning));
    box.append(sec);
  }
  if (data.usage) {
    const sec = aiSection('语感与搭配');
    sec.append(el('p', 'jp-ai-text', data.usage));
    box.append(sec);
  }
  if (data.translation) {
    const sec = aiSection('参考译文');
    sec.append(el('p', 'jp-ai-text', data.translation));
    box.append(sec);
  }

  if (Array.isArray(data.forms) && data.forms.length) {
    const sec = aiSection('活用');
    const list = el('div', 'jp-ai-forms');
    for (const f of data.forms) {
      const row = el('div', 'jp-ai-form');
      row.append(el('span', 'jp-ai-form-label', f.label || '形'));
      const body = el('span', 'jp-ai-form-body');
      body.append(el('b', '', f.form));
      const anno = annoLine(f.reading, f.romaji);
      if (anno) body.append(el('span', 'jp-ai-anno', anno));
      row.append(body);
      list.append(row);
    }
    sec.append(list);
    box.append(sec);
  }

  const syn = aiTags('近义', data.synonyms);
  const ant = aiTags('反义', data.antonyms);
  if (syn || ant) {
    const sec = aiSection('近义 / 反义');
    if (syn) sec.append(syn);
    if (ant) sec.append(ant);
    box.append(sec);
  }

  if (Array.isArray(data.notes) && data.notes.length) {
    const sec = aiSection('说明');
    for (const n of data.notes) {
      const row = el('div', 'jp-ai-note');
      row.append(el('b', '', n.label || '说明'), document.createTextNode(' ' + (n.text || '')));
      sec.append(row);
    }
    box.append(sec);
  }

  if (Array.isArray(data.structure) && data.structure.length) {
    const sec = aiSection('句子成分');
    for (const part of data.structure) {
      const row = el('div', 'jp-ai-structure');
      const left = el('div', 'jp-ai-structure-left');
      left.append(el('span', 'jp-ai-part', part.part || '成分'));
      if (part.exact === false) left.append(el('span', 'jp-ai-flag', '参考'));
      const right = el('div', 'jp-ai-structure-right');
      right.append(el('p', 'jp-ai-jp', part.jp || ''));
      const anno = annoLine(part.reading, part.romaji);
      if (anno) right.append(el('p', 'jp-ai-anno', anno));
      if (part.note) right.append(el('p', 'jp-ai-note', part.note));
      row.append(left, right);
      sec.append(row);
    }
    box.append(sec);
  }

  if (Array.isArray(data.points) && data.points.length) {
    const sec = aiSection('考点');
    const list = el('ul', 'jp-ai-points');
    for (const p of data.points) {
      const li = el('li');
      li.append(el('b', '', p.type || '表达'), document.createTextNode(' ' + (p.text || '')), el('span', 'jp-ai-point-explain', p.explain || ''));
      list.append(li);
    }
    sec.append(list);
    box.append(sec);
  }

  if (Array.isArray(data.examples) && data.examples.length) {
    const sec = aiSection('例句');
    for (const ex of data.examples) {
      const item = el('div', 'jp-ai-example');
      item.append(el('p', 'jp-ai-jp', ex.jp || ''));
      const anno = annoLine(ex.reading, ex.romaji);
      if (anno) item.append(el('p', 'jp-ai-anno', anno));
      if (ex.zh) item.append(el('p', 'jp-ai-zh', ex.zh));
      sec.append(item);
    }
    box.append(sec);
  }

  if (Array.isArray(data.tokens) && data.tokens.length) {
    const useful = data.tokens.filter((t) => t.gloss || t.note);
    if (useful.length) {
      const sec = aiSection('逐词注音');
      const list = el('div', 'jp-ai-tokens');
      for (const t of data.tokens) {
        const row = el('div', 'jp-ai-token');
        const left = el('span', 'jp-ai-token-word');
        left.append(el('b', '', t.surface || ''));
        const anno = annoLine(t.reading, t.romaji);
        if (anno) left.append(el('span', 'jp-ai-anno', anno));
        const right = el('span', 'jp-ai-token-body');
        if (t.pos) right.append(el('span', 'jp-ai-token-pos', t.pos));
        if (t.gloss) right.append(el('span', '', t.gloss));
        if (t.note) right.append(el('span', 'jp-ai-token-note', t.note));
        row.append(left, right);
        list.append(row);
      }
      sec.append(list);
      box.append(sec);
    }
  }

  if (Array.isArray(data.warnings) && data.warnings.length) {
    for (const w of data.warnings) box.append(el('p', 'jp-warning', w));
  }

  const footerBits = [];
  if (usage) footerBits.push(aiUsageText(usage));
  if (result && result.model) footerBits.push(result.model);
  if (opts.cached) footerBits.push('来自本机缓存');
  if (footerBits.filter(Boolean).length) {
    box.append(el('p', 'jp-ai-footer', footerBits.filter(Boolean).join(' · ')));
  }
  const pick = state.currentPick;
  if (pick) {
    const g = meaningFromAnalysis(pick.kind, data);
    if (g) {
      pick.aiGloss = g;
      saveWork();
      renderPicks();
    }
  }
  dom['jp-save'].hidden = false;
  updateAnalyze();
}

function renderAiError(err) {
  state.ai = null;
  state.aiUsage = null;
  const box = dom['jp-result'];
  box.textContent = '';
  const wrap = el('div', 'jp-error');
  const code = err && err.code;
  let message = String((err && err.message) || err || 'AI 讲解失败');
  if (code === 'no_provider') message = '还没有配置 AI 服务。可以在「AI 服务」里加一个自己的 Key，或让管理员配置云端。';
  else if (code === 'upstream') message = '模型服务没有返回结果。可能是网络、额度或服务商暂时不可用。';
  else if (code === 'invalid_output') message = '模型返回的内容不符合格式，这次没有采用。可以重试一次。';
  else if (code === 'empty_output') message = '模型没有给出释义或译文，可以换一种问法再试。';
  wrap.append(el('p', '', message));
  const actions = el('div', 'jp-ai-actions');
  const retry = el('button', 'jp-button is-quiet', '重试');
  retry.type = 'button';
  retry.addEventListener('click', runAi);
  const link = el('a', 'jp-link', '去 AI 服务');
  link.href = '/public/ai.html';
  actions.append(retry, link);
  wrap.append(actions);
  box.append(wrap);
  dom['jp-save'].hidden = true;
  updateAnalyze();
}

async function runAi() {
  if (!state.sel || !state.doc || state.aiBusy) return;
  const kind = state.sel.kind === 'sentence' ? 'sentence' : state.sel.kind === 'phrase' ? 'phrase' : 'word';
  const quote = state.sel.text || state.doc.text.slice(state.sel.start, state.sel.end);
  const context = state.context || '';
  const tokens = state.doc.tokens
    .filter((t) => t.kind === 'word' && t.end > state.sel.start && t.start < state.sel.end)
    .map((t) => {
      const entry = lookupToken(state.dict, t);
      return {
        surface: t.surface,
        reading: toHiragana(t.reading),
        romaji: romajiForToken(t),
        pos: tokenPosLabel(t),
        gloss: entry ? entryGloss(entry) : '',
      };
    })
    .slice(0, 80);
  const key = aiCacheKey(kind);
  const selection = state.sel;
  const cached = state.aiCache[key];
  if (cached && cached.data) {
    state.mode = kind;
    state.aiUsage = cached.usage || null;
    renderAiAnalysis({ data: cached.data, usage: cached.usage || null }, { cached: true });
    toast('已从本机缓存读取');
    return;
  }

  setAiBusy(true);
  showResultLoading(state.mode === 'sentence' ? 'AI 正在拆分句子…' : 'AI 正在讲解…');
  try {
    const out = await analyzeJapanese(
      { kind, quote, context, tokens },
      { provider: { chat: (messages, options) => chatCompletion(messages, options && options.maxTokens, options) } },
    );
    state.aiCache[key] = { data: out.data, usage: out.usage || null, at: Date.now() };
    writeAiCache();
    if (state.sel !== selection) return;
    renderAiAnalysis(out);
    toast('AI 讲解已生成');
  } catch (err) {
    console.error(err);
    if (state.sel === selection) renderAiError(err);
  } finally {
    setAiBusy(false);
  }
}

async function runCorrect() {
  const input = dom['jp-input'];
  const note = dom['jp-dlg-note'];
  const text = input.value.trim();
  if (!text) {
    note.textContent = '先贴一段日语，或点「填入示例」。';
    note.classList.add('is-error');
    return;
  }
  const btn = dom['jp-dlg-correct'];
  if (btn.disabled) return;
  btn.disabled = true;
  const oldText = btn.textContent;
  btn.textContent = '校对中…';
  note.textContent = 'AI 正在校对，只改明显错字和助词…';
  note.classList.remove('is-error');
  try {
    const out = await correctJapanese(text, {
      provider: { chat: (messages, options) => chatCompletion(messages, options && options.maxTokens, options) },
    });
    input.value = out.data.text;
    const changes = out.data.changes || [];
    if (changes.length) {
      const brief = changes.slice(0, 3).map((c) => (c.from || '∅') + '→' + (c.to || '∅')).join('；');
      note.textContent = '改了 ' + changes.length + ' 处：' + brief + (changes.length > 3 ? ' 等' : '');
      toast('已校对本段文本');
    } else {
      note.textContent = '没有发现需要改的地方。';
      toast('没有发现明显错误');
    }
    note.classList.remove('is-error');
  } catch (err) {
    const code = err && err.code;
    note.textContent = code === 'no_provider'
      ? '还没有配置 AI 服务，去「AI 服务」加一个自己的 Key。'
      : '纠错失败：' + String((err && err.message) || err);
    note.classList.add('is-error');
  } finally {
    btn.disabled = false;
    btn.textContent = oldText;
  }
}

function compactAi(data) {
  if (!data) return null;
  const take = (arr, n) => (Array.isArray(arr) ? arr.slice(0, n) : []);
  return {
    kind: data.kind,
    title: data.title,
    quote: data.quote,
    reading: data.reading,
    romaji: data.romaji,
    pos: data.pos,
    gloss: data.gloss,
    meaning: data.meaning,
    usage: data.usage,
    translation: data.translation,
    forms: take(data.forms, 8),
    synonyms: take(data.synonyms, 8),
    antonyms: take(data.antonyms, 8),
    notes: take(data.notes, 5),
    examples: take(data.examples, 3),
    structure: take(data.structure, 8),
    points: take(data.points, 5),
    tokens: take(data.tokens, 40),
    warnings: take(data.warnings, 4),
  };
}

function buildPrint() {
  const box = dom['jp-print'];
  box.textContent = '';
  const now = new Date();
  const head = el('header', 'jp-print-head');
  head.append(el('p', 'jp-print-kicker', 'FOLIO · 日语精读'));
  head.append(el('h1', '', '日语精读清单'));
  head.append(el('p', 'jp-print-meta', state.cards.length + ' 张卡片 · ' + now.getFullYear() + '/' + (now.getMonth() + 1) + '/' + now.getDate()));
  box.append(head);

  for (const card of state.cards) {
    const item = el('article', 'jp-print-card');
    item.append(el('h2', '', card.title || card.form || ''));
    const anno = annoLine(card.reading, card.romaji);
    if (anno) item.append(el('p', 'jp-print-anno', anno));
    if (card.pos) item.append(el('p', 'jp-print-pos', card.pos));
    if (card.gloss) item.append(el('p', 'jp-print-gloss', card.gloss));
    if (card.quote) item.append(el('blockquote', 'jp-print-quote', card.quote));
    if (card.context && card.context !== card.quote) item.append(el('p', 'jp-print-context', card.context));
    if (card.ai) {
      if (card.ai.meaning) item.append(el('p', 'jp-print-note', card.ai.meaning));
      if (card.ai.translation) item.append(el('p', 'jp-print-note', '译文：' + card.ai.translation));
      if (Array.isArray(card.ai.points) && card.ai.points.length) {
        item.append(el('p', 'jp-print-note', '考点：' + card.ai.points.map((p) => p.type + ' ' + p.text).join('；')));
      }
    }
    box.append(item);
  }
  box.append(el('p', 'jp-print-foot', '由 Folio 生成 · 本机数据，不上传'));
}

function printCards() {
  if (!state.cards.length) {
    toast('还没有卡片，先点一个词存卡');
    return;
  }
  buildPrint();
  printPreparedSheet();
}

function printPreparedSheet() {
  dom['jp-print'].hidden = false;
  document.body.classList.add('jp-printing');
  const clean = () => {
    document.body.classList.remove('jp-printing');
    dom['jp-print'].hidden = true;
    dom['jp-print'].replaceChildren();
  };
  window.addEventListener('afterprint', clean, { once: true });
  window.print();
}

function renderStoredCard(card) {
  if (card.ai) {
    state.ai = card.ai;
    state.aiUsage = null;
    renderAiAnalysis({ data: card.ai }, { cached: true });
    dom['jp-save'].hidden = true;
    return;
  }
  const result = dom['jp-result'];
  result.textContent = '';
  result.append(el('h3', 'jp-entry-title', card.title || ''));
  const anno = annoLine(card.reading, card.romaji);
  if (anno) result.append(el('p', 'jp-entry-reading', anno));
  if (card.gloss) result.append(el('p', 'jp-entry-gloss', card.gloss));
  if (card.context) {
    result.append(el('h4', 'jp-section-title', '原句'));
    result.append(el('p', 'jp-context', card.context));
  }
}

function applyEntry(entry) {
  if (!entry) return;
  const token = state.doc ? state.doc.tokens.find((t) => t.kind === 'word' && (t.basic === entryHeadword(entry) || t.surface === entryHeadword(entry))) : null;
  if (token) {
    const info = classifyRange(state.doc, token.start, token.end);
    const pick = makePick(info, 'word', state.doc.text.slice(info.start, info.end));
    state.picks.w.set(pick.key, pick);
    state.checked.add(pick.key);
    renderPicks();
    paintPicked();
    openDetail('w', pick.key);
    return;
  }
  state.entry = entry;
  state.token = null;
  state.sel = null;
  state.currentPick = null;
  state.ai = null;
  state.aiUsage = null;
  state.mode = 'entry';
  state.quote = entryHeadword(entry);
  state.context = '';
  dom['jp-detail-title'].textContent = '词条';
  showQuote(state.quote, '词典 · 词');
  dom['jp-clear'].hidden = true;
  dom['jp-save'].hidden = false;
  dom['jp-sel-status'].textContent = '词典 · 词';
  paintMarks(0, 0);
  renderWord(null, entry);
  updateAnalyze();
  openDialog(dom['jp-detail']);
}

function openLookup() {
  closeDrawer();
  dom['jp-lookup-results'].textContent = '';
  dom['jp-lookup-input'].value = '';
  dom['jp-lookup-note'].textContent = state.dict ? '词库共 ' + state.dict.entries.length.toLocaleString('zh-CN') + ' 条。' : '词库还在载入。';
  if (typeof dom['jp-lookup'].showModal === 'function') dom['jp-lookup'].showModal();
  else dom['jp-lookup'].setAttribute('open', '');
  dom['jp-lookup-input'].focus();
}

function renderLookup() {
  const q = dom['jp-lookup-input'].value;
  const box = dom['jp-lookup-results'];
  box.textContent = '';
  if (!state.dict) {
    box.append(el('p', 'jp-lookup-empty', '词库还在载入，请稍等。'));
    return;
  }
  const results = searchDictionary(state.dict, q, 24);
  if (!q.trim()) {
    box.append(el('p', 'jp-lookup-empty', '输入日语、假名或中文，例如「食べる」「たべる」「吃」。'));
    return;
  }
  if (!results.length) {
    box.append(el('p', 'jp-lookup-empty', '没找到「' + q.trim() + '」。试试辞书形、假名，或换一个中文词。'));
    return;
  }
  for (const entry of results) {
    const item = el('button', 'jp-lookup-item');
    item.type = 'button';
    item.append(el('span', 'jp-lookup-word', entryHeadword(entry)));
    item.append(el('span', 'jp-lookup-reading', [entryReading(entry), entry.lv || ''].filter(Boolean).join(' · ')));
    item.append(el('span', 'jp-lookup-gloss', entryGloss(entry)));
    item.addEventListener('click', () => {
      closeDialog(dom['jp-lookup']);
      applyEntry(entry);
    });
    box.append(item);
  }
}

function openDialog(dialog) {
  if (!dialog) return;
  if (typeof dialog.showModal === 'function') {
    if (!dialog.open) dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }
}
function closeDialog(dialog) {
  if (!dialog) return;
  if (typeof dialog.close === 'function' && dialog.open) dialog.close();
  else dialog.removeAttribute('open');
}

async function loadDictionary() {
  const res = await fetch('/src/data/jp-dict.json', { cache: 'force-cache' });
  if (!res.ok) throw new Error('dictionary ' + res.status);
  const data = await res.json();
  if (!data || !Array.isArray(data.entries) || !data.index) throw new Error('dictionary shape');
  return data;
}

function loadTokenizer() {
  return new Promise((resolve, reject) => {
    if (!window.kuromoji || typeof window.kuromoji.builder !== 'function') {
      reject(new Error('kuromoji missing'));
      return;
    }
    const timer = setTimeout(() => reject(new Error('tokenizer timeout')), 45000);
    try {
      window.kuromoji.builder({ dicPath: '/public/vendor/kuromoji/dict/' }).build((err, tokenizer) => {
        clearTimeout(timer);
        if (err) reject(err);
        else resolve(tokenizer);
      });
    } catch (err) {
      clearTimeout(timer);
      reject(err);
    }
  });
}

function bindEvents() {
  const openPaste = () => {
    dom['jp-input'].value = state.doc ? state.doc.text : '';
    dom['jp-dlg-note'].textContent = '文本只留在本机；分词和词库释义离线可用。AI 纠错会把这段文本发给你选的 AI 服务商。';
    dom['jp-dlg-note'].classList.remove('is-error');
    openDialog(dom['jp-dlg']);
    dom['jp-input'].focus();
  };
  dom['jp-open'].addEventListener('click', openPaste);
  dom['jp-empty-open'].addEventListener('click', openPaste);
  dom['jp-sample'].addEventListener('click', () => setText(SAMPLE));
  dom['jp-dlg-sample'].addEventListener('click', () => { dom['jp-input'].value = SAMPLE; });
  dom['jp-dlg-close'].addEventListener('click', () => closeDialog(dom['jp-dlg']));
  dom['jp-dlg-cancel'].addEventListener('click', () => closeDialog(dom['jp-dlg']));
  dom['jp-dlg-start'].addEventListener('click', () => {
    const value = dom['jp-input'].value.trim();
    if (!value) {
      dom['jp-dlg-note'].textContent = '先贴一段日语，或点「填入示例」。';
      dom['jp-dlg-note'].classList.add('is-error');
      return;
    }
    closeDialog(dom['jp-dlg']);
    setText(value);
  });
  dom['jp-input'].addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') dom['jp-dlg-start'].click();
  });

  dom['jp-lookup-open'].addEventListener('click', openLookup);
  dom['jp-lookup-close'].addEventListener('click', () => closeDialog(dom['jp-lookup']));
  dom['jp-lookup-input'].addEventListener('input', renderLookup);
  dom['jp-lookup-input'].addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const first = dom['jp-lookup-results'].querySelector('.jp-lookup-item');
      if (first) first.click();
    }
  });

  dom['jp-cards-open'].addEventListener('click', openDrawer);
  dom['jp-cards-close'].addEventListener('click', closeDrawer);
  dom['jp-scrim'].addEventListener('click', closeDrawer);
  dom['jp-save'].addEventListener('click', saveCard);
  dom['jp-clear'].addEventListener('click', removeCurrentPick);
  dom['jp-close-sel'].addEventListener('click', () => resetDetail('', { close: true }));
  dom['jp-analyze'].addEventListener('click', runAi);
  dom['jp-rail-mini'].addEventListener('click', toggleRailMini);
  dom['jp-exam-open'].addEventListener('click', openExam);
  dom['jp-exam-close'].addEventListener('click', () => closeDialog(dom['jp-exam']));
  for (const button of dom['jp-exam'].querySelectorAll('[data-exam-view]')) {
    button.addEventListener('click', () => setExamView(button.dataset.examView));
  }
  dom['jp-exam-bulk'].addEventListener('change', (e) => {
    const direction = e.target.value;
    if (!direction) return;
    for (const pick of checkedPicks()) pick.exam.direction = direction;
    e.target.value = '';
    saveWork();
    renderExam();
  });
  dom['jp-exam-all'].addEventListener('click', () => {
    for (const pick of allPicks()) state.checked.add(pick.key);
    saveWork();
    renderPicks();
    renderExam();
  });
  dom['jp-exam-none'].addEventListener('click', () => {
    state.checked.clear();
    saveWork();
    renderPicks();
    renderExam();
  });
  dom['jp-exam-print'].addEventListener('click', printExam);
  dom['jp-anno-kana'].addEventListener('click', () => toggleAnno('kana'));
  dom['jp-anno-romaji'].addEventListener('click', () => toggleAnno('romaji'));
  dom['jp-dlg-correct'].addEventListener('click', runCorrect);
  dom['jp-cards-print'].addEventListener('click', printCards);

  dom['jp-doc'].addEventListener('click', (e) => {
    const tok = e.target.closest && e.target.closest('.jp-tok');
    if (!tok) return;
    if (Date.now() - state.lastRangeAt < 220) return;
    const start = Number(tok.dataset.s);
    const end = Number(tok.dataset.e);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return;
    window.getSelection()?.removeAllRanges();
    applyRange(start, end);
  });
  document.addEventListener('mouseup', () => {
    setTimeout(readSelection, 0);
  });
  document.addEventListener('touchend', () => {
    setTimeout(readSelection, 30);
  });
  dom['jp-doc'].addEventListener('keyup', (e) => {
    if (e.shiftKey || e.key.startsWith('Arrow')) readSelection();
  });
}

async function boot() {
  bindDom();
  state.anno = readAnno();
  state.railMini = readRailMini();
  state.aiCache = readAiCache();
  applyAnno();
  applyRailMini();
  renderPicks();
  bindEvents();
  refreshAiBadge();
  state.cards = readCards();
  renderCards();
  setLoading(true);
  setProgress('正在载入本地词库…');
  let dictError = null;
  let tokenizerError = null;
  try {
    state.dict = await loadDictionary();
  } catch (err) {
    dictError = err;
    console.error(err);
  }
  setProgress('正在准备日语分词器（约 17MB，本机解压）…');
  try {
    state.tokenizer = await loadTokenizer();
  } catch (err) {
    tokenizerError = err;
    console.error(err);
  }
  setProgress('');
  setLoading(false);

  if (tokenizerError) {
    dom['jp-empty'].hidden = false;
    dom['jp-doc'].textContent = '';
    dom['jp-sel-status'].textContent = '分词器加载失败';
    dom['jp-result'].textContent = '';
    const box = el('div', 'jp-error');
    box.append(el('p', '', '日语分词器没有加载成功。刷新页面再试；「查词」仍可使用本机词库。'));
    dom['jp-result'].append(box);
    return;
  }

  const wantsSample = new URLSearchParams(location.search).has('sample');
  state.samplePreview = wantsSample;
  const work = readJSON(localStorage, LS_WORK);
  const saved = typeof work?.text === 'string' ? work.text : readSavedText();
  setText(wantsSample ? SAMPLE : saved || SAMPLE, { persist: false, picks: wantsSample ? null : work?.picks });
  if (dictError) {
    dom['jp-sel-status'].textContent = '词库加载失败，仍可分词';
    toast('词库加载失败：释义会显示未收录');
  }
}

boot().catch((err) => {
  console.error(err);
  toast('日语精读台启动失败');
});
