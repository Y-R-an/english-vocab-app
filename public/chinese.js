/**
 * 语文工作台：原文只负责排版和选区，解释全部交给引擎。
 * 这里不拼提示词、不解析模型 JSON，免得界面和模型输出互相污染。
 */
import { tokenizeDocument, trimRange, classifySelection, paragraphAt, sentenceAt, excerpt } from '../src/chinese/text.js';
import { analyze } from '../src/chinese/engine.js';
import { chatCompletion, activeProvider } from './ai-config.js';

const KIND_LABEL = { character: '字', lexical: '词', sentence: '句', classical: '文言', appreciation: '鉴赏' };
const DOC_KEY = 'evs-zh-doc-v1';
const CARD_KEY = 'evs-zh-cards-v1';
const SAMPLE = '庆历四年春，滕子京谪守巴陵郡。越明年，政通人和，百废具兴。乃重修岳阳楼，增其旧制，刻唐贤今人诗赋于其上，属予作文以记之。\n\n予观夫巴陵胜状，在洞庭一湖。衔远山，吞长江，浩浩汤汤，横无际涯；朝晖夕阴，气象万千。此则岳阳楼之大观也，前人之述备矣。';

const $ = (id) => document.getElementById(id);
const el = {
  doc: $('zh-doc'), wrap: $('zh-wrap'), layer: $('zh-sel-layer'), empty: $('zh-empty'),
  stats: $('zh-stats'), status: $('zh-sel-status'),
  chips: $('zh-chips'), quote: $('zh-quote'), quoteText: $('zh-quote-text'), quoteMeta: $('zh-quote-meta'),
  result: $('zh-result'), railTitle: $('zh-rail-title'), analyze: $('zh-analyze'), save: $('zh-save'),
  closeSel: $('zh-close-sel'), open: $('zh-open'), emptyOpen: $('zh-empty-open'), sample: $('zh-sample'),
  dlg: $('zh-dlg'), input: $('zh-input'), dlgNote: $('zh-dlg-note'), dlgClose: $('zh-dlg-close'),
  dlgCancel: $('zh-dlg-cancel'), dlgStart: $('zh-dlg-start'), dlgSample: $('zh-dlg-sample'),
  ai: $('zh-ai'), cardsOpen: $('zh-cards-open'), cardCount: $('zh-card-count'),
  drawer: $('zh-cards'), scrim: $('zh-scrim'), cardsClose: $('zh-cards-close'), cardList: $('zh-card-list'),
  toast: $('zh-toast'),
};

const state = {
  text: '', doc: null, sel: null, kind: 'lexical', result: null,
  busy: false, req: 0, cards: [], applying: false, lastTouch: 0,
};
let toastTimer = 0;
let touchTimer = 0;

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}
function saveJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 无痕模式忽略 */ }
}

function toast(message) {
  el.toast.textContent = message;
  el.toast.hidden = false;
  el.toast.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.classList.remove('is-on');
    setTimeout(() => { el.toast.hidden = true; }, 180);
  }, 2200);
}

function setEmpty(isEmpty) {
  el.empty.hidden = !isEmpty;
  el.doc.hidden = isEmpty;
  el.wrap.classList.toggle('is-empty', isEmpty);
}

function renderChips() {
  for (const btn of el.chips.querySelectorAll('button')) {
    const on = Boolean(state.sel) && btn.dataset.kind === state.kind;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.disabled = !state.sel || state.busy;
  }
}

function updateAnalyze() {
  el.analyze.disabled = !state.sel || state.busy;
  el.analyze.textContent = state.busy ? '分析中…' : (state.result ? '重新分析' : '分析');
  el.analyze.setAttribute('aria-busy', state.busy ? 'true' : 'false');
}

function updateStatus() {
  if (!state.sel) {
    el.status.textContent = '未选中';
    el.railTitle.textContent = '选中一处';
    return;
  }
  const p = paragraphAt(state.doc, state.sel.start);
  const s = sentenceAt(state.doc, state.sel.start);
  const bits = [];
  if (p) bits.push('第 ' + (p.index + 1) + ' 段');
  if (s && state.sel.scope !== 'paragraph') bits.push('第 ' + (s.index + 1) + ' 句');
  bits.push(state.sel.length + ' 字');
  el.status.textContent = (KIND_LABEL[state.sel.kind] || '句') + ' · ' + bits.join(' · ');
  el.railTitle.textContent = (KIND_LABEL[state.kind] || '') + ' · 分析';
}

function renderDoc(text) {
  const doc = tokenizeDocument(text);
  state.doc = doc;
  state.text = doc.text;
  el.doc.textContent = '';
  for (const p of doc.paragraphs) {
    const pEl = document.createElement('p');
    pEl.dataset.s = String(p.start);
    pEl.dataset.e = String(p.end);
    for (const t of p.tokens) {
      if (t.kind === 'ws' || t.kind === 'punct' || t.kind === 'other') {
        pEl.appendChild(document.createTextNode(t.text));
        continue;
      }
      const span = document.createElement('span');
      span.className = 'zh-tok';
      span.dataset.s = String(t.start);
      span.dataset.e = String(t.end);
      span.textContent = t.text;
      pEl.appendChild(span);
    }
    el.doc.appendChild(pEl);
  }
  setEmpty(!doc.text.trim());
  el.stats.textContent = doc.text.trim()
    ? doc.stats.hanChars + ' 字 · ' + doc.stats.paragraphs + ' 段 · ' + doc.stats.sentences + ' 句'
    : '等一段文字';
  saveJson(DOC_KEY, doc.text.slice(0, 60000));
}

function setDocument(text, options = {}) {
  const next = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
  if (next === state.text && state.doc && !options.force) return;
  clearSelection({ quiet: true });
  state.result = null;
  renderDoc(next);
  renderHint(next.trim() ? '点一个词，或拖选一句话。选中后可以换类型，再点「分析」。' : '还没有材料。粘贴一段课文，或先看示例。');
  updateAnalyze();
  updateStatus();
  if (options.toast) toast(options.toast);
}

function clearMarks() {
  el.layer.textContent = '';
}

function pointAt(offset) {
  const target = Math.max(0, Math.min(state.text.length, offset));
  for (const p of el.doc.querySelectorAll('p[data-s]')) {
    const start = Number(p.dataset.s);
    const end = Number(p.dataset.e);
    if (target < start || target > end) continue;
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    let acc = start;
    let last = null;
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const len = node.nodeValue.length;
      if (target <= acc + len) return { node, offset: target - acc };
      acc += len;
      last = { node, offset: len };
    }
    if (last) return last;
  }
  return null;
}

function paintMarks(start, end) {
  clearMarks();
  if (!state.text || start == null || end == null || end <= start) return;
  const a = pointAt(start);
  const b = pointAt(end);
  if (!a || !b) return;
  let rects;
  try {
    const range = document.createRange();
    range.setStart(a.node, a.offset);
    range.setEnd(b.node, b.offset);
    rects = range.getClientRects();
  } catch { return; }
  const wrapRect = el.wrap.getBoundingClientRect();
  const seen = new Set();
  for (const rect of rects) {
    if (rect.width < 1 || rect.height < 1) continue;
    const top = Math.round(rect.top - wrapRect.top + el.wrap.scrollTop);
    const left = Math.round(rect.left - wrapRect.left + el.wrap.scrollLeft);
    const key = top + ':' + left + ':' + Math.round(rect.width);
    if (seen.has(key)) continue;
    seen.add(key);
    const mark = document.createElement('span');
    mark.className = 'zh-mark';
    mark.style.top = top + 'px';
    mark.style.left = left + 'px';
    mark.style.width = Math.max(1, Math.round(rect.width)) + 'px';
    mark.style.height = Math.max(1, Math.round(rect.height)) + 'px';
    el.layer.appendChild(mark);
  }
}

function absoluteOffset(node, offset, isEnd) {
  if (!node) return 0;
  if (node.nodeType === Node.TEXT_NODE) {
    const parent = node.parentElement;
    const span = parent && parent.closest('.zh-tok');
    if (span) return Number(span.dataset.s) + Math.max(0, Math.min(offset, node.nodeValue.length));
    const p = parent && parent.closest('p[data-s]');
    if (p) {
      const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      let acc = Number(p.dataset.s);
      while (walker.nextNode()) {
        const cur = walker.currentNode;
        if (cur === node) return acc + Math.max(0, Math.min(offset, cur.nodeValue.length));
        acc += cur.nodeValue.length;
      }
    }
    return 0;
  }
  if (node.nodeType === Node.ELEMENT_NODE) {
    const span = node.closest('.zh-tok');
    if (span) return isEnd ? Number(span.dataset.e) : Number(span.dataset.s);
    const p = node.closest('p[data-s]');
    if (p) return isEnd ? Number(p.dataset.e) : Number(p.dataset.s);
  }
  return 0;
}

function readSelection() {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  if (!el.doc.contains(range.startContainer) || !el.doc.contains(range.endContainer)) return null;
  let start = absoluteOffset(range.startContainer, range.startOffset, false);
  let end = absoluteOffset(range.endContainer, range.endOffset, true);
  if (end < start) { const t = start; start = end; end = t; }
  if (end - start < 1) return null;
  return trimRange(state.doc, start, end);
}

function clearNativeSelection() {
  state.applying = true;
  try {
    const sel = window.getSelection();
    if (sel) sel.removeAllRanges();
  } catch { /* 忽略 */ }
  state.applying = false;
}

function applySelection(range) {
  if (!range || !range.text) return;
  const meta = classifySelection(range.text);
  state.req++;
  state.busy = false;
  state.result = null;
  state.sel = {
    start: range.start,
    end: range.end,
    text: range.text,
    kind: meta.kind,
    scope: meta.scope,
    hanChars: meta.hanChars,
    length: meta.length,
    before: state.text.slice(Math.max(0, range.start - 30), range.start),
    after: state.text.slice(range.end, Math.min(state.text.length, range.end + 30)),
  };
  state.kind = meta.kind;
  state.req++;
  clearNativeSelection();
  renderChips();
  updateStatus();
  paintMarks(range.start, range.end);
  renderQuote();
  el.save.hidden = true;
  renderHint('已选中。换类型不必重新选，点上面的「字 / 词 / 句 / 文言 / 鉴赏」再分析。');
  updateAnalyze();
}

function clearSelection(options = {}) {
  state.req++;
  state.sel = null;
  state.busy = false;
  state.result = null;
  clearMarks();
  el.quote.hidden = true;
  el.quoteText.textContent = '';
  el.quoteMeta.textContent = '';
  el.save.hidden = true;
  renderChips();
  updateAnalyze();
  updateStatus();
  if (!options.quiet) {
    renderHint('在左边点一个词，或拖选一句话。选中后可以换类型，再点「分析」。');
  }
}

function renderQuote() {
  if (!state.sel) { el.quote.hidden = true; return; }
  el.quote.hidden = false;
  el.quoteText.textContent = excerpt(state.sel.text, 180);
  el.quoteText.title = state.sel.text;
  const p = paragraphAt(state.doc, state.sel.start);
  const s = sentenceAt(state.doc, state.sel.start);
  const bits = [];
  if (p) bits.push('第 ' + (p.index + 1) + ' 段');
  if (s && state.sel.scope !== 'paragraph') bits.push('第 ' + (s.index + 1) + ' 句');
  bits.push(KIND_LABEL[state.sel.kind] || '句');
  bits.push(state.sel.length + ' 字');
  el.quoteMeta.textContent = bits.join(' · ');
}

function renderHint(text) {
  el.result.textContent = '';
  const p = document.createElement('p');
  p.className = 'zh-hint';
  p.textContent = text;
  el.result.appendChild(p);
}

function renderLoading() {
  el.result.textContent = '';
  const box = document.createElement('div');
  box.className = 'zh-loading';
  box.setAttribute('aria-label', '正在分析');
  for (let i = 0; i < 3; i++) box.appendChild(document.createElement('span'));
  el.result.appendChild(box);
}

function addText(className, text) {
  if (!text) return null;
  const p = document.createElement('p');
  p.className = className;
  p.textContent = text;
  return p;
}

function renderAnalysis(data, options = {}) {
  el.result.textContent = '';
  if (!data) { renderHint('没有可展示的内容。'); return; }
  const article = document.createElement('article');
  article.className = 'zh-analysis';

  const title = document.createElement('h2');
  title.className = 'zh-analysis-title';
  title.textContent = data.title || '分析';
  article.appendChild(title);

  const metaBits = [];
  if (data.kind) metaBits.push(KIND_LABEL[data.kind] || data.kind);
  if (data.reading) metaBits.push(data.reading);
  if (options.usage && options.usage.total_tokens) metaBits.push(options.usage.total_tokens + ' tokens');
  if (metaBits.length) {
    const meta = document.createElement('p');
    meta.className = 'zh-analysis-meta';
    meta.textContent = metaBits.join(' · ');
    article.appendChild(meta);
  }

  if (data.gloss) article.appendChild(addText('zh-gloss', data.gloss));

  if (data.tags && data.tags.length) {
    const tags = document.createElement('div');
    tags.className = 'zh-tags';
    for (const tag of data.tags) {
      const span = document.createElement('span');
      span.textContent = tag;
      tags.appendChild(span);
    }
    article.appendChild(tags);
  }

  if (data.notes && data.notes.length) {
    const box = document.createElement('div');
    box.className = 'zh-kv';
    for (const note of data.notes) {
      const row = document.createElement('div');
      row.className = 'zh-kv-row';
      const label = document.createElement('span');
      label.className = 'zh-kv-label';
      label.textContent = note.label;
      const text = document.createElement('span');
      text.className = 'zh-kv-text';
      text.textContent = note.text;
      row.append(label, text);
      box.appendChild(row);
    }
    article.appendChild(box);
  }

  if (data.sections && data.sections.length) {
    for (const section of data.sections) {
      const wrap = document.createElement('section');
      wrap.className = 'zh-section';
      const h = document.createElement('h3');
      h.textContent = section.heading;
      const p = document.createElement('p');
      p.textContent = section.text;
      wrap.append(h, p);
      article.appendChild(wrap);
    }
  }

  if (data.examples && data.examples.length) {
    const wrap = document.createElement('section');
    wrap.className = 'zh-section';
    const h = document.createElement('h3');
    h.textContent = '例句';
    const ul = document.createElement('ul');
    ul.className = 'zh-examples';
    for (const item of data.examples) {
      const li = document.createElement('li');
      const text = document.createElement('p');
      text.textContent = item.text;
      li.appendChild(text);
      if (item.note) {
        const note = document.createElement('p');
        note.className = 'zh-example-note';
        note.textContent = item.note;
        li.appendChild(note);
      }
      ul.appendChild(li);
    }
    wrap.append(h, ul);
    article.appendChild(wrap);
  }

  if (data.evidence && data.evidence.length) {
    const wrap = document.createElement('section');
    wrap.className = 'zh-section';
    const h = document.createElement('h3');
    h.textContent = '原文';
    wrap.appendChild(h);
    for (const item of data.evidence) {
      const quote = document.createElement('blockquote');
      quote.className = 'zh-evidence';
      quote.textContent = item.quote;
      wrap.appendChild(quote);
      if (item.note) {
        const note = document.createElement('p');
        note.className = 'zh-example-note';
        note.textContent = item.note;
        wrap.appendChild(note);
      }
    }
    article.appendChild(wrap);
  }

  if (data.warnings && data.warnings.length) {
    for (const warning of data.warnings) {
      const p = addText('zh-warning', warning);
      if (p) article.appendChild(p);
    }
  }

  el.result.appendChild(article);
}

function errorMessage(err) {
  const code = err && err.code;
  if (code === 'no_provider') return '还没有配置 AI 服务。去「AI 服务」加一个自己的 Key，或让管理员写 .env 用云端。';
  if (code === 'ambiguous_quote') return '这段文字在原文里无法唯一定位。重新拖选一次，或者把原文里的生僻空格去掉。';
  if (code === 'invalid_output') return '模型没有按约定返回内容。可以重试一次，或换一个模型。';
  if (code === 'upstream') return '模型服务没有返回结果：' + (err.message || '检查 Key、余额和网络。');
  return (err && err.message) || '分析失败，稍后再试。';
}

function renderError(err) {
  el.result.textContent = '';
  const box = document.createElement('div');
  box.className = 'zh-error';
  const p = document.createElement('p');
  p.textContent = errorMessage(err);
  box.appendChild(p);
  const actions = document.createElement('div');
  actions.className = 'zh-error-actions';
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'zh-quiet';
  retry.textContent = '重试';
  retry.addEventListener('click', () => runAnalysis());
  actions.appendChild(retry);
  if (!activeProvider()) {
    const link = document.createElement('a');
    link.className = 'zh-quiet';
    link.href = '/public/ai.html';
    link.textContent = '去 AI 服务';
    actions.appendChild(link);
  }
  box.appendChild(actions);
  el.result.appendChild(box);
  el.save.hidden = true;
}

function setBusy(busy) {
  state.busy = busy;
  renderChips();
  updateAnalyze();
}

async function runAnalysis() {
  if (!state.sel || state.busy) return;
  const request = ++state.req;
  setBusy(true);
  renderLoading();
  el.save.hidden = true;
  try {
    const result = await analyze({
      text: state.text,
      start: state.sel.start,
      end: state.sel.end,
      quote: state.sel.text,
      kind: state.kind,
    }, {
      provider: { chat: (messages, options) => chatCompletion(messages, options && options.maxTokens, options) },
    });
    if (request !== state.req) return;
    state.result = result;
    renderAnalysis(result.structuredData, { usage: result.usage });
    el.save.hidden = false;
    if (result.warnings && result.warnings.length) toast('结果已返回，有 ' + result.warnings.length + ' 条定位提醒');
  } catch (err) {
    if (request !== state.req) return;
    state.result = null;
    renderError(err);
  } finally {
    if (request === state.req) setBusy(false);
  }
}

function saveCard() {
  if (!state.result || !state.sel) return;
  const data = state.result.structuredData;
  const card = {
    id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    at: Date.now(),
    kind: data.kind,
    title: data.title,
    reading: data.reading,
    gloss: data.gloss,
    tags: data.tags || [],
    notes: data.notes || [],
    sections: data.sections || [],
    examples: data.examples || [],
    evidence: data.evidence || [],
    warnings: data.warnings || [],
    quote: state.sel.text.slice(0, 240),
  };
  state.cards = [card, ...state.cards.filter((c) => c.title !== card.title || c.quote !== card.quote)].slice(0, 60);
  saveJson(CARD_KEY, state.cards);
  renderCardCount();
  renderCards();
  el.save.hidden = true;
  toast('已存为卡片');
}

function cardDate(ts) {
  try {
    return new Date(ts).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch { return ''; }
}

function renderCardCount() {
  el.cardCount.textContent = String(state.cards.length);
  el.cardsOpen.setAttribute('aria-label', '卡片，共 ' + state.cards.length + ' 张');
}

function renderCards() {
  el.cardList.textContent = '';
  if (!state.cards.length) {
    const p = document.createElement('p');
    p.className = 'zh-drawer-empty';
    p.textContent = '还没有卡片。分析完一条，点「存为卡片」。';
    el.cardList.appendChild(p);
    return;
  }
  for (const card of state.cards) {
    const item = document.createElement('article');
    item.className = 'zh-card';
    item.dataset.id = card.id;
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'zh-card-open';
    const head = document.createElement('span');
    head.className = 'zh-card-head';
    const kind = document.createElement('span');
    kind.className = 'zh-card-kind';
    kind.textContent = KIND_LABEL[card.kind] || '分析';
    const date = document.createElement('span');
    date.className = 'zh-card-date';
    date.textContent = cardDate(card.at);
    head.append(kind, date);
    const title = document.createElement('strong');
    title.textContent = card.title || '未命名';
    const quote = document.createElement('span');
    quote.className = 'zh-card-quote';
    quote.textContent = card.quote || '';
    open.append(head, title, quote);
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'zh-card-del';
    del.setAttribute('aria-label', '删除卡片');
    del.textContent = '×';
    del.addEventListener('click', (event) => {
      event.stopPropagation();
      state.cards = state.cards.filter((c) => c.id !== card.id);
      saveJson(CARD_KEY, state.cards);
      renderCardCount();
      renderCards();
      toast('已删除');
    });
    open.addEventListener('click', () => openCard(card));
    item.append(open, del);
    el.cardList.appendChild(item);
  }
}

function openCard(card) {
  state.req++;
  state.busy = false;
  state.sel = null;
  state.result = null;
  clearMarks();
  renderChips();
  updateAnalyze();
  el.railTitle.textContent = '卡片';
  el.status.textContent = cardDate(card.at);
  el.quote.hidden = false;
  el.quoteText.textContent = card.quote || '';
  el.quoteText.title = card.quote || '';
  el.quoteMeta.textContent = (KIND_LABEL[card.kind] || '分析') + ' · 已存档';
  renderAnalysis(card);
  closeDrawer();
}

function openDrawer() {
  el.drawer.hidden = false;
  el.scrim.hidden = false;
  document.body.classList.add('zh-drawer-open');
  el.cardsClose.focus();
}
function closeDrawer() {
  el.drawer.hidden = true;
  el.scrim.hidden = true;
  document.body.classList.remove('zh-drawer-open');
}

function openDialog(prefill) {
  el.input.value = prefill || '';
  el.dlgNote.textContent = '不联网也能排版和选中；解释需要配置 AI 服务。';
  el.dlgNote.classList.remove('is-error');
  if (typeof el.dlg.showModal === 'function') el.dlg.showModal();
  else el.dlg.setAttribute('open', '');
  setTimeout(() => el.input.focus(), 30);
}
function closeDialog() {
  if (typeof el.dlg.close === 'function') el.dlg.close();
  else el.dlg.removeAttribute('open');
}

function startFromDialog() {
  const text = el.input.value.trim();
  if (!text) {
    el.dlgNote.textContent = '先贴一段中文，再打开。';
    el.dlgNote.classList.add('is-error');
    el.input.focus();
    return;
  }
  setDocument(text, { force: true, toast: '已打开。选中字词开始。' });
  closeDialog();
}

async function refreshAiBadge() {
  if (activeProvider()) {
    el.ai.textContent = 'AI · 自备 Key';
    el.ai.classList.add('is-ready');
    el.ai.title = '解释请求直接发给你在「AI 服务」里配置的服务商';
    return;
  }
  el.ai.textContent = '检查 AI…';
  el.ai.classList.remove('is-ready');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2600);
  try {
    const res = await fetch('/api/ai/status', { signal: controller.signal });
    const data = await res.json();
    if (data && data.configured) {
      el.ai.textContent = 'AI · 云端';
      el.ai.classList.add('is-ready');
      el.ai.title = '解释请求走本应用的云端接口';
    } else {
      el.ai.textContent = 'AI 未配置';
      el.ai.title = '还没有可用的 AI 服务，去「AI 服务」加一个 Key';
    }
  } catch {
    el.ai.textContent = 'AI 未配置';
    el.ai.title = '还没有可用的 AI 服务，去「AI 服务」加一个 Key';
  } finally {
    clearTimeout(timer);
  }
}

function bind() {
  el.open.addEventListener('click', () => openDialog(''));
  el.emptyOpen.addEventListener('click', () => openDialog(''));
  el.dlgClose.addEventListener('click', closeDialog);
  el.dlgCancel.addEventListener('click', closeDialog);
  el.dlgStart.addEventListener('click', startFromDialog);
  el.dlgSample.addEventListener('click', () => {
    el.input.value = SAMPLE;
    el.input.focus();
  });
  el.dlg.addEventListener('click', (event) => { if (event.target === el.dlg) closeDialog(); });
  el.dlg.addEventListener('close', () => el.dlgNote.classList.remove('is-error'));

  el.sample.addEventListener('click', () => {
    if (state.text.trim() && !window.confirm('用示例替换当前原文？')) return;
    setDocument(SAMPLE, { force: true, toast: '示例已打开。' });
  });

  el.chips.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-kind]');
    if (!btn || !state.sel || state.busy) return;
    state.kind = btn.dataset.kind;
    state.result = null;
    state.req++;
    renderChips();
    updateStatus();
    el.save.hidden = true;
    renderHint('已切到「' + (KIND_LABEL[state.kind] || '') + '」，点「分析」看结果。');
    updateAnalyze();
  });

  el.analyze.addEventListener('click', runAnalysis);
  el.closeSel.addEventListener('click', () => clearSelection());
  el.save.addEventListener('click', saveCard);
  el.cardsOpen.addEventListener('click', openDrawer);
  el.cardsClose.addEventListener('click', closeDrawer);
  el.scrim.addEventListener('click', closeDrawer);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !el.drawer.hidden) closeDrawer();
  });

  el.doc.addEventListener('mouseup', () => {
    setTimeout(() => {
      const range = readSelection();
      if (range) applySelection(range);
    }, 0);
  });

  el.doc.addEventListener('click', (event) => {
    if (readSelection()) return;
    const token = event.target.closest('.zh-tok');
    if (!token) return;
    const start = Number(token.dataset.s);
    const end = Number(token.dataset.e);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return;
    applySelection(trimRange(state.doc, start, end));
  });

  el.doc.addEventListener('touchend', () => {
    clearTimeout(touchTimer);
    touchTimer = setTimeout(() => {
      const range = readSelection();
      if (range) applySelection(range);
    }, 120);
  });

  el.doc.addEventListener('keyup', (event) => {
    if (!event.shiftKey) return;
    const range = readSelection();
    if (range) applySelection(range);
  });

  el.doc.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') clearSelection();
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshAiBadge();
  });
}

function init() {
  state.cards = loadJson(CARD_KEY, []);
  if (!Array.isArray(state.cards)) state.cards = [];
  renderCardCount();
  renderCards();
  bind();
  refreshAiBadge();
  const saved = loadJson(DOC_KEY, '');
  const params = new URLSearchParams(location.search);
  if (params.get('sample') === '1') {
    renderDoc(SAMPLE);
    renderHint('点一个词，或拖选一句话。');
  } else if (saved && String(saved).trim()) {
    renderDoc(String(saved));
    renderHint('上次的材料还在。点一个词，或拖选一句话。');
  } else {
    renderDoc('');
    renderHint('还没有材料。粘贴一段课文，或先看示例。');
  }
  updateStatus();
  updateAnalyze();
}

init();
