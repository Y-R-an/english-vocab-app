// 选词台：左侧纸面文章 + 右侧 Words / Phrases / Sentences 三栏。
// 单击选词、拖选成短语或整句；左侧高亮与右侧清单双向对应。
import { tokenizeDocument, POS_LABEL } from '/src/tokenizer.js';
import { createDict } from '/src/dict.js';
import { segmentMarks, GRAMMAR_CATS, normalizeGrammar } from '/src/ai.js';
import { startTour } from './tour.js';
import { DEMO_TEXT, DEMO_GLOSS, DEMO_PHRASE, DEMO_SENTENCE, DEMO_TRANSLATION, DEMO_GRAMMAR } from './demo-data.js';

const $ = (id) => document.getElementById(id);
const docEl = $('doc');
const scrollEl = $('scroll');

const DEMO = DEMO_TEXT;
const DEMO_MODE = new URLSearchParams(location.search).has('demo');

let dict = null;
// 相近词表（WordNet 派生 + 同义 + 反义），key 是小写原形
let REL = {};
// view: 'one' 只看最近一次选中的那一条（左侧栏同一时刻只亮一项，像 PDF 里那样）
//       'all' 用右下角的篮子切成「全部选中」
const state = { doc: null, words: new Map(), phrases: new Map(), sentences: new Map(), bands: new Set(), view: 'one', recent: [], auto: new Set() };

// recent 是选中顺序栈：最后一项就是右栏「当前」显示的东西
function forget(kind, key) {
  const i = state.recent.findIndex((r) => r.kind === kind && r.key === key);
  if (i >= 0) state.recent.splice(i, 1);
}
function remember(kind, key) {
  forget(kind, key);
  state.recent.push({ kind, key });
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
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
// 只把「缺什么」发给本机服务端（server.mjs 的 /api/ai），API key 不进浏览器。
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
};

const AI_STORE = 'select-ai-v1';
const ctxCache = new Map();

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
  try {
    const r = await fetch('/api/ai/status');
    const j = await r.json();
    AI.configured = Boolean(j && j.configured);
  } catch {
    AI.configured = false;
  }
  if (AI.configured === false) tip('未配置 AI：把 DEEPSEEK_API_KEY 写进 .env 再重启，缺释义的词和句法会自动补');
  // 首屏渲染常常早于这次探测：探测回来再补一遍，别让缺释义的项一直挂着
  if (AI.configured) queueAi();
}

async function callAi(payload) {
  const r = await fetch('/api/ai', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || !j.ok) throw new Error((j && (j.error || j.message)) || 'http ' + r.status);
  return j;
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

async function flushGloss(batch) {
  try {
    const j = await callAi({ task: 'gloss', items: batch });
    const got = new Set();
    for (const it of j.items || []) {
      if (it && it.w && it.zh) { AI.gloss.set(it.w, { zh: it.zh, pos: it.pos || '' }); got.add(it.w); }
    }
    for (const it of batch) if (!got.has(it.w)) AI.missG.add(it.w);
    aiSave();
  } catch (err) {
    console.warn('AI 补释义失败：', err);
    for (const it of batch) AI.missG.add(it.w);
    tip('AI 补释义失败，' + String(err.message || err));
  } finally {
    for (const it of batch) AI.pendingG.delete(it.w);
    renderRail();
  }
}

async function queueGrammar(s) {
  if (!s || AI.grammar.has(s.key) || AI.pendingS.has(s.key) || AI.missS.has(s.key)) return;
  AI.pendingS.add(s.key);
  setTimeout(renderRail, 0);
  try {
    const j = await callAi({ task: 'grammar', sentence: s.text });
    if (j.data) AI.grammar.set(s.key, j.data);
    else AI.missS.add(s.key);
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
    const [gk, lemma, words, rel, zipf] = await Promise.all([
      get('gk.json'), get('lemma.json'), get('words.json'), get('rel.json').catch(() => ({})),
      get('zipf.json').catch(() => ({})),
    ]);
    dict = createDict({ gk, lemma, words, zipf });
    REL = rel || {};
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
          (isWord ? ' data-base="' + esc(t.base) + '" data-pc="' + pcOf(t.pos) + '" data-band="' + (bandOfToken(t) || '') + '"' : '') +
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

// 短语色条：按每行的真实矩形画覆盖层，只压字的下半截（上边齐、底角圆）；折行处分开画、各自收口
// 一组 token 的「行片段」：用 Range 取字形本身的框（不含 token 的水平 padding），
// 同一行（top 差 < 3px）合并成一段，换行处自然断开
function bandRows(gis) {
  const rows = [];
  for (const gi of gis) {
    const el = spanOf(gi);
    if (!el) continue;
    const rg = document.createRange();
    rg.selectNodeContents(el);
    for (const r of rg.getClientRects()) {
      if (r.width < 0.5 || r.height < 0.5) continue;
      const last = rows[rows.length - 1];
      if (last && Math.abs(last.top - r.top) < 3) {
        last.left = Math.min(last.left, r.left);
        last.right = Math.max(last.right, r.right);
        last.bottom = Math.max(last.bottom, r.bottom);
        last.height = Math.max(last.height, r.height);
      } else {
        rows.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom, height: r.height });
      }
    }
  }
  return rows;
}

function paintBands() {
  const layer = document.getElementById('bands');
  if (!layer) return;
  layer.textContent = '';
  if (!state.phrases.size) return;
  const docRect = docEl.getBoundingClientRect();
  const putBand = (row, first, last) => {
    const d = document.createElement('div');
    d.className = 'band' + (first ? ' start' : '') + (last ? ' end' : '');
    d.style.left = row.left - docRect.left - 2 + 'px';
    d.style.width = row.right - row.left + 4 + 'px';
    d.style.top = row.top - docRect.top + row.height * 0.48 + 'px';
    d.style.height = row.height * 0.34 + 'px';
    layer.appendChild(d);
  };
  for (const p of state.phrases.values()) {
    const gis = p.gis.slice().sort((a, b) => a - b);
    const head = p.head || 0, tail = p.tail || 0;
    if (!head || !tail) {
      const rows = bandRows(gis);
      rows.forEach((row, i) => putBand(row, i === 0, i === rows.length - 1));
      continue;
    }
    // 中间夹成分的短语：头尾各画一段半高色条，中间那截只连一条底部虚线，表示「这是一整个短语」
    const headRows = bandRows(gis.slice(0, head));
    const tailRows = bandRows(gis.slice(gis.length - tail));
    headRows.forEach((row, i) => putBand(row, i === 0, false));
    tailRows.forEach((row, i) => putBand(row, false, i === tailRows.length - 1));
    for (const row of bandRows(gis)) {
      const d = document.createElement('div');
      d.className = 'band-dash';
      d.style.left = row.left - docRect.left - 2 + 'px';
      d.style.width = row.right - row.left + 4 + 'px';
      // 虚线贴着字形底边（row 是 Range 的字形框，不是行盒），压到 0.82 行高会穿过文字
      d.style.top = row.bottom - docRect.top + 2 + 'px';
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
  paintBands();
}

// 窗口缩放 / 字体就绪后字形位置会变，色条要跟着重画
addEventListener('resize', () => requestAnimationFrame(paintBands));
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => paintBands());

function toggleWord(base, gi, from, rel) {
  if (!base) return;
  const cur = state.words.get(base);
  const inText = occurrencesOfBase(base);
  // 从右栏联想加进来的词本来不在正文里，点文中同名词时应该「升格」成正文词，而不是取消
  if (cur && !cur.gis.length && inText.length) {
    cur.gis = inText;
    cur.via = null; // 进了正文就是根，不再挂在联想父节点下
    const t = state.doc.tokens[inText[0]];
    if (t && t.pos !== '?') cur.pos = t.pos;
    remember('w', base);
    state.view = 'one';
  } else if (cur) {
    state.words.delete(base);
    forget('w', base);
  } else {
    const t = gi == null ? null : state.doc.tokens[gi];
    const pos = (t && t.pos !== '?') ? t.pos : (dict ? dict.posOf(base) : null);
    state.words.set(base, { base, pos, gis: inText, via: from ? { rel: rel || 'r', from } : null });
    remember('w', base);
    state.view = 'one';
  }
  paint(); renderRail();
}

function togglePhrase(text, gis) {
  const key = text.toLowerCase();
  if (state.phrases.has(key)) { state.phrases.delete(key); forget('p', key); }
  else { state.phrases.set(key, { text, gis }); remember('p', key); state.view = 'one'; }
  paint(); renderRail();
}

function toggleSentence(sent) {
  if (!sent) return;
  if (state.sentences.has(sent.key)) { state.sentences.delete(sent.key); forget('s', sent.key); }
  else { state.sentences.set(sent.key, sent); remember('s', sent.key); state.view = 'one'; queueTranslate(sent); }
  paint(); renderRail();
}

function focusEntry(kind, key) {
  const bag = kind === 'w' ? state.words : kind === 'p' ? state.phrases : state.sentences;
  const e = bag.get(key);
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
  if (dict && dict.has(w.base)) {
    const s = dict.senses(w.base, { pos, limit: 99 });
    if (s.items.length) {
      return {
        abbr: s.abbr || posZh(w.pos), pos: s.pos || w.pos || '',
        shown: s.items, items: s.items, more: 0, open: true, ai: false,
      };
    }
  }
  const a = AI.gloss.get(w.base);
  if (a && a.zh) {
    return { abbr: posZh(a.pos || w.pos), pos: a.pos || w.pos || '', shown: [a.zh], items: [a.zh], more: 0, open: true, ai: true };
  }
  return { abbr: posZh(w.pos), pos: w.pos || '', shown: [], items: [], more: 0, open: true, ai: false };
}

function glossOf(w) {
  const s = senseOf(w);
  return { zh: s.shown.join('；'), ai: s.ai };
}

// 句子卡片：从句底色 + 标记词三角 + 类型/先行词小标签（对照 PDF 第 9 页右栏）
function sentCard(s, compact) {
  const g = AI.grammar.get(s.key);
  const x = '<button class="x" data-kind="s" data-key="' + esc(s.key) + '" title="移除">×</button>';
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
    return '<li class="sent compact" data-kind="s" data-key="' + esc(s.key) + '">' +
      '<span class="w"><span class="w-short">' + esc(short) + '</span>' +
      '<span class="w-full">' + esc(s.text) + '</span></span>' +
      '<span class="g"><b class="empty">' + esc(label) + '</b></span>' + x + zhLine + '</li>';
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
  return '<li class="sent" data-kind="s" data-key="' + esc(s.key) + '">' +
    '<div class="sent-body">' + body + '</div>' +
    zhLine +
    '<div class="sent-chips">' + chips + ants + '</div>' +
    (notes ? '<ul class="sent-notes">' + notes + '</ul>' : '') +
    (mainBits ? '<div class="sent-main">主干：' + mainBits + '</div>' : '') +
    '<div class="sent-foot"><span class="ai-tag">AI 标注</span>' + x + '</div>' +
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
  const band = dict ? dict.bandOf(w.base) : null;
  const mark = band
    ? '<sup class="bm" data-band="' + band + '" title="' + esc(BAND_NAME[band] + ' · 词频符号 ' + BAND_MARK[band]) + '">' + BAND_MARK[band] + '</sup>'
    : '';
  const rel = relRows(w.base);
  // 由哪个词、哪一类关系延伸来的，第几层 —— 打印时靠这行和缩进看出从属
  const origin = via
    ? '<div class="via"><span class="k k-' + via.rel + '">' + esc(REL_LABEL[via.rel] || '相关') + '</span>' +
      '<span>由 <b>' + esc(via.from) + '</b> 延伸 · 第 ' + (depth + 1) + ' 层</span></div>'
    : '';
  return '<li class="word" data-kind="w" data-key="' + esc(w.base) + '" data-depth="' + depth + '">' +
    '<span class="w">' + esc(w.base) + mark + outside + '</span>' +
    '<span class="g">' + sub.trim() + '</span>' +
    '<button class="x" data-kind="w" data-key="' + esc(w.base) + '" title="移除">×</button>' +
    origin +
    (rel ? '<div class="rel">' + rel + '</div>' : '') +
    (children ? '<ul class="sub">' + children + '</ul>' : '') +
  '</li>';
}

function item(kind, key, title, sub, meta) {
  return '<li data-kind="' + kind + '" data-key="' + esc(key) + '">' +
    '<span class="w">' + esc(title) + '</span>' +
    '<span class="g">' + sub + '</span>' +
    '<button class="x" data-kind="' + kind + '" data-key="' + esc(key) + '" title="移除">×</button>' +
  '</li>';
}

function renderRail() {
  const words = [...state.words.values()];
  const phrases = [...state.phrases.values()];
  const sents = [...state.sentences.values()];
  const total = words.length + phrases.length + sents.length;
  const all = state.view === 'all';

  const basket = $('basket');
  basket.classList.toggle('on', all);
  basket.setAttribute('aria-pressed', all ? 'true' : 'false');
  basket.title = all ? '只看当前选中' : '查看全部选中';
  basket.dataset.empty = total ? '0' : '1';
  $('badge').textContent = String(total);

  // 取「最后一条仍然存在的选中」，栈顶被 × 删掉时自动回退
  const bagOf = (kind) => (kind === 'w' ? state.words : kind === 'p' ? state.phrases : state.sentences);
  let last = null;
  for (let i = state.recent.length - 1; i >= 0; i--) {
    const r = state.recent[i];
    if (bagOf(r.kind).has(r.key)) { last = r; break; }
  }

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
  const P = phrases.map((p) => {
    const k = p.text.toLowerCase();
    const a = AI.gloss.get(k);
    const sub = a && a.zh
      ? esc(a.zh) + '<i class="ai-dot" title="AI 按语境补的释义">AI</i>'
      : AI.pendingG.has(k) ? '<span class="empty pending">补释义中…</span>'
        : '<span class="empty">待补释义</span>';
    return { key: k, title: p.text, sub };
  });
  const S = sents.map((s) => ({ key: s.key, sent: s }));

  const draw = (secId, ulId, kind, rows, hint, renderer) => {
    const shown = all ? rows : rows.filter((r) => last && last.kind === kind && r.key === last.key);
    $(ulId).innerHTML = shown.length
      ? shown.map((r) => (renderer ? renderer(r) : item(kind, r.key, r.title, r.sub))).join('')
      : '<li class="empty-row">' + hint + '</li>';
    $(secId).classList.toggle('on', total === 0 || shown.length > 0);
  };
  const shownWords = all ? roots
    : (last && last.kind === 'w' && state.words.has(last.key) ? [last.key] : []);
  const emptyWordHint = state.bands.size && !state.words.size
    ? '这一段没有' + bandLabel(state.bands) + '词'
    : '单击文中的词';
  $('words').innerHTML = shownWords.length ? treeHtml(shownWords, new Set()) : '<li class="empty-row">' + emptyWordHint + '</li>';
  $('sec-w').classList.toggle('on', total === 0 || shownWords.length > 0);
  draw('sec-p', 'phrases', 'p', P, '拖选 2–4 个词');
  draw('sec-s', 'sentences', 's', S, '拖选整句', (r) => sentCard(r.sent, all));

  $('count').textContent = words.length + ' 词 · ' + phrases.length + ' 短语 · ' + sents.length + ' 句';
  setTimeout(queueAi, 0);
}

// ---- 默认标注：按 wordfreq 的 zipf 分数分档，四档互斥 + 一档考纲外，档位可多选叠加 ----
// 阈值在 src/dict.js 的 BAND_ZIPF（5.1 / 4.7 / 4.1）：基础 599、初级 693、中级 1175、高级 1210。
// 「考纲外」＝不在高考词表里的词（resilience、relatable 这类）；单选它就是在圈全文生词。
const MODES = new Set(['base', 'low', 'mid', 'high', 'out']);
// 档位名一律 Level 0–4：现在用的是通用词频，还没有真实的高考统计，
// 所以不叫「基础/初级/高级」，免得被当成官方难度分级
const BAND_HINT = {
  base: 'Level 0：最常用的一档（zipf ≥ 5.1，约 600 词）',
  low: 'Level 1：常用的一档（4.7 ≤ zipf < 5.1，约 700 词）',
  mid: 'Level 2：中间一档（4.1 ≤ zipf < 4.7，约 1200 词）',
  high: 'Level 3：较少见的一档（zipf < 4.1，约 1200 词）',
  out: 'Level 4：不在高考词表里的词（含词库没收录的），默认不圈',
};
const BAND_NAME = { base: 'Level 0', low: 'Level 1', mid: 'Level 2', high: 'Level 3', out: 'Level 4' };
const BAND_ORDER = ['base', 'low', 'mid', 'high', 'out'];
const BAND_MARK = { base: '0', low: '1', mid: '2', high: '3', out: '*' };
// 功能词不进清单：代词、限定词、介词、连词、助动词、情态词、关系词、数词
const FUNCTION_POS = new Set(['pron', 'det', 'prep', 'conj', 'aux', 'modal', 'rel', 'num']);
// 专名也不进：拿人名、地名当生词背没有意义
const SKIP_POS = new Set(['np']);

// 一个 token 落在哪一档：不在 gk 词表里的算考纲外；功能词与专名不进清单
function bandOfToken(t) {
  if (!dict || !t || t.kind !== 'word') return null;
  if (FUNCTION_POS.has(t.pos) || SKIP_POS.has(t.pos)) return null;
  return /\bgk\b/.test(dict.tagOf(t.base)) ? dict.zipfBand(t.base) : 'out';
}

const bandLabel = (set) => BAND_ORDER.filter((b) => set.has(b)).map((b) => BAND_NAME[b]).join('、');

// 档位按钮是多选：点一档加一档，点第二下撤掉；「关」表示一档都不选
function syncSeg() {
  for (const b of $('seg').querySelectorAll('button')) {
    const m = b.dataset.mode;
    const on = m === 'off' ? !state.bands.size : state.bands.has(m);
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  }
}

function applyAuto(bands) {
  state.bands = new Set(bands);
  syncSeg();
  // 只有用户自己加的（不在上一轮 auto 里）才算「手工增删」，切档提示才说得准
  const manual = [...state.words.keys()].filter((k) => !state.auto.has(k)).length;
  state.auto.clear();
  state.words.clear();
  if (state.bands.size && dict && state.doc) {
    const seen = new Set();
    for (const t of state.doc.tokens) {
      if (t.kind !== 'word' || seen.has(t.base)) continue;
      seen.add(t.base);
      const band = bandOfToken(t);
      if (!band || !state.bands.has(band)) continue;
      state.words.set(t.base, { base: t.base, pos: t.pos, gis: occurrencesOfBase(t.base), via: null });
      state.auto.add(t.base);
    }
  }
  state.recent = state.recent.filter((r) => r.kind !== 'w');
  if (state.words.size) remember('w', [...state.words.keys()][0]);
  // 自动标注一上来是成批的，直接摊开篮子；单条视图留给手工点的词
  state.view = state.words.size > 1 ? 'all' : 'one';
  paint(); renderRail();
  if (state.bands.size) {
    const label = bandLabel(state.bands);
    if (!state.words.size) {
      tip('这一段没有' + label + '词，换一档，或者手工点选要背的词');
    } else {
      const hint = state.bands.size === 1 ? (BAND_HINT[[...state.bands][0]] || label) : '已选 ' + label;
      tip((manual ? '切换档位已重建默认标注 · ' : '') + hint + '，已圈 ' + state.words.size + ' 词');
    }
  }
}

function tip(text) {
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
  state.view = 'one';
  paint(); renderRail();
}

// 拖选后浏览器还会补一个 click，用这个标记把它吃掉，避免同一次拖选又被当成单击
let suppressClick = false;

docEl.addEventListener('mouseup', () => {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return;
  const range = sel.getRangeAt(0);
  if (!docEl.contains(range.commonAncestorContainer)) return;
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

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const sel = window.getSelection();
    if (sel) sel.removeAllRanges();
  }
});

$('words').addEventListener('click', onRailClick);
$('phrases').addEventListener('click', onRailClick);
$('sentences').addEventListener('click', onRailClick);

function onRailClick(e) {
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
  if (li) focusEntry(li.dataset.kind, li.dataset.key);
}

$('seg').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-mode]');
  if (!b) return;
  const m = b.dataset.mode;
  if (m === 'off') { applyAuto(new Set()); return; }
  const next = new Set(state.bands);
  if (next.has(m)) next.delete(m); else next.add(m);
  applyAuto(next);
});

// 篮子：在「当前这一条」和「全部选中」之间切
$('basket').addEventListener('click', () => {
  state.view = state.view === 'all' ? 'one' : 'all';
  renderRail();
  if (state.view === 'all') { const rs = document.querySelector('.rail-scroll'); if (rs) rs.scrollTop = 0; }
});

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
      band: dict ? dict.bandOf(w.base) : null,
      items: all,
      on: all.map((_, i) => i < 2),
      ai: s.ai,
      // PDF 只分两级：第 2 层及以下一律压成第 2 层
      // 默写默认问法：高频/初中词「给中文写英文」，其余「给英文写中文」（见 dict.examDir）。
      // 选词台不再给切换入口，要改就在考查编辑器里按词改
      dir: dict ? dict.examDir(w.base) : 'e2c',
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
    words, phrases, sentences,
  };
}

$('cta').addEventListener('click', () => {
  const w = state.words.size, p = state.phrases.size, s = state.sentences.size;
  if (!w && !p && !s) { tip('先选点东西'); return; }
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

$('swap').addEventListener('click', () => {
  $('src').value = state.doc ? state.doc.text : DEMO;
  $('dlg').showModal();
});

$('ok').addEventListener('click', (e) => {
  const text = $('src').value.trim();
  $('dlg').close();
  if (!text) { e.preventDefault(); return; }
  boot(text);
});

function boot(text) {
  state.doc = tokenizeDocument(text, { dict });
  state.words.clear();
  state.phrases.clear();
  state.sentences.clear();
  state.recent = [];
  state.view = 'one';
  state.bands = new Set();
  ctxCache.clear();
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
      state.view = 'one';
    }
  }
  const text = state.doc.text;
  const pi = text.toLowerCase().indexOf('by the end of');
  if (pi >= 0) {
    const gis = state.doc.tokens.filter((t) => t.start >= pi && t.end <= pi + 'by the end of'.length).map((t) => t.gi);
    if (gis.length) { state.phrases.set('by the end of', { text: text.slice(pi, pi + 13), gis }); remember('p', 'by the end of'); state.view = 'one'; }
  }
  const si = text.toLowerCase().indexOf('people who generate');
  if (si >= 0) {
    const t = state.doc.tokens.find((x) => x.start === si && x.kind === 'word');
    const s = t && sentenceAt(t.gi);
    if (s) { state.sentences.set(s.key, s); remember('s', s.key); state.view = 'one'; }
  }
  paint();
  renderRail();
}

// ---- 演示模式：固定内容，不调用任何真实 AI ----
function seedDemoGloss() {
  for (const [k, v] of Object.entries(DEMO_GLOSS)) AI.gloss.set(k, v);
}

function seedDemo() {
  const want = ['everyone', 'prevail', 'resilience', 'redemption'];
  for (const base of want) {
    const t = state.doc.tokens.find((x) => x.kind === 'word' && x.base === base);
    if (!t) continue;
    state.words.set(base, { base, pos: t.pos, gis: occurrencesOfBase(base), via: null });
  }
  const text = state.doc.text;
  const pi = text.toLowerCase().indexOf(DEMO_PHRASE);
  if (pi >= 0) {
    const gis = state.doc.tokens
      .filter((t) => t.start >= pi && t.end <= pi + DEMO_PHRASE.length)
      .map((t) => t.gi);
    if (gis.length) state.phrases.set(DEMO_PHRASE, { text: text.slice(pi, pi + DEMO_PHRASE.length), gis });
  }
  const si = text.indexOf(DEMO_SENTENCE);
  const first = si >= 0 ? state.doc.tokens.find((t) => t.start === si && t.kind === 'word') : null;
  const sent = first ? sentenceAt(first.gi) : null;
  if (sent) {
    AI.grammar.set(sent.key, normalizeGrammar(DEMO_GRAMMAR, sent.text));
    AI.tr.set(sent.key, DEMO_TRANSLATION);
    state.sentences.set(sent.key, sent);
    remember('s', sent.key);
  }
  state.view = 'all';
  paint();
  renderRail();
}

function focusDemoPhrase() {
  if (!state.phrases.has(DEMO_PHRASE)) return;
  remember('p', DEMO_PHRASE);
  state.view = 'one';
  paint();
  renderRail();
}

function focusDemoSentence() {
  const sent = [...state.sentences.values()][0];
  if (!sent) return;
  remember('s', sent.key);
  state.view = 'one';
  paint();
  renderRail();
}

function startDemoTour() {
  startTour([
    {
      target: '#seg button[data-mode="mid"]',
      title: '先按词频圈词',
      text: '点 Level 2，这一档的词会一起标出来。也可以再点别的档位叠加，或者手工点词增减。',
      advance: 'click',
      delay: 420,
    },
    {
      target: 'span[data-base="relatable"]',
      title: '点一个词，右边就是考点',
      text: '词性用英文简写，释义只留最省的两条。relatable 词库没收录，这条是按上下文预生成的，带 AI 标。',
      advance: 'click',
      delay: 320,
    },
    {
      target: '#phrases li[data-kind="p"]',
      title: '拖 2–4 个词，就是一条短语',
      text: '这句里已经替你选好 starts their journey。右边是它的中文，纸面上会单独成一行。',
      advance: 'next',
      before: focusDemoPhrase,
    },
    {
      target: '#sentences li[data-kind="s"]',
      title: '长句交给 AI 标语法',
      text: '拖选整句就会进这里：定语从句、先行词、非谓语、句子主干和中文译文，都是预生成的固定结果。',
      advance: 'next',
      before: focusDemoSentence,
    },
    {
      target: '#basket',
      title: '篮子：当前一条 / 全部选中',
      text: '右下角这个篮子，切一下就摊开全部选中的词、短语和句子。打印前通常在这里核对一遍。',
      advance: 'click',
      delay: 360,
    },
    {
      target: '#cta',
      title: '生成清单，下一步定考查',
      text: '选完点这里。接下来是考查编辑器：先核对内容，再勾要考的部分，最后才出纸。',
      advance: 'click',
      terminal: true,
    },
  ], {
    end: { href: '/public/select.html', restart: '/public/select.html?demo=1' },
  });
}


// ---- 历史记录：左侧归档栏、书页右移、翻页加载 ----
const hist = { open: false, loaded: false, loading: false, items: [], current: '' };

const histEl = $('history');
const histListEl = $('history-list');
const histFootEl = $('history-foot');
const histToggleEl = $('hist-toggle');

function histDate(ms) {
  const d = new Date(Number(ms) || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '.' + p(d.getMonth() + 1) + '.' + p(d.getDate());
}

function renderHistory() {
  if (!histListEl) return;
  if (hist.loading) {
    histListEl.innerHTML = '<div class="history-loading"><i></i><i></i><i></i></div>';
    histFootEl.textContent = '';
    return;
  }
  if (!hist.items.length) {
    histListEl.innerHTML = '<div class="history-empty">还没有保存过清单。<br>生成一份之后，它会带着文章标题出现在这里。<br><a href="/">去首页登录</a></div>';
    histFootEl.textContent = '清单只存在自己的账号里';
    return;
  }
  histListEl.innerHTML = hist.items.map((it, i) => {
    const no = String(i + 1).padStart(2, '0');
    const on = it.id === hist.current ? ' on' : '';
    return '<button class="hist-item' + on + '" data-id="' + esc(it.id) + '" title="翻到这一页">' +
      '<span class="hist-no">' + no + '</span>' +
      '<span><span class="hist-title">' + esc(it.title || '未命名清单') + '</span>' +
      '<span class="hist-meta">' + histDate(it.updated_at || it.created_at) + '</span></span>' +
      '</button>';
  }).join('');
  histFootEl.textContent = '已保存 ' + hist.items.length + ' 份 · 点标题翻页';
}

async function loadHistory() {
  if (hist.loaded || hist.loading) return;
  hist.loading = true;
  renderHistory();
  try {
    const r = await fetch('/api/history', { headers: { accept: 'application/json' } });
    if (r.status === 401) {
      hist.items = [];
      histListEl.innerHTML = '<div class="history-empty">历史记录跟着账号走。<br>先登录，再回来翻之前做的清单。<br><a href="/">去登录</a></div>';
      histFootEl.textContent = '未登录';
      hist.loaded = true;
      return;
    }
    const j = await r.json();
    if (!r.ok || !j.ok) throw new Error((j && j.error) || ('HTTP ' + r.status));
    hist.items = Array.isArray(j.items) ? j.items : [];
    hist.loaded = true;
  } catch (err) {
    histListEl.innerHTML = '<div class="history-error">历史记录没加载出来：' + esc(String(err.message || err)) + '</div>';
    histFootEl.textContent = '稍后再试';
  } finally {
    hist.loading = false;
    renderHistory();
  }
}

function setHistoryOpen(open) {
  hist.open = Boolean(open);
  document.body.classList.toggle('history-open', hist.open);
  histToggleEl.setAttribute('aria-expanded', String(hist.open));
  histEl.setAttribute('aria-hidden', String(!hist.open));
  if (hist.open) loadHistory();
}

histToggleEl.addEventListener('click', () => setHistoryOpen(!hist.open));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && hist.open) setHistoryOpen(false);
});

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

// 历史清单只存「选了哪些、考了哪些」，原文用 source 重新分词，再按 base / 原文片段重建选中态
function restorePayload(payload) {
  if (!payload || !payload.source) { tip('这份清单没有原文，打不开'); return; }
  // 同一页里翻历史，段落/句子的 key 会重复：先清掉上一页的语法与译文，防串页
  AI.grammar.clear();
  AI.tr.clear();
  AI.pendingS.clear();
  AI.pendingT.clear();
  AI.missS.clear();
  AI.missT.clear();
  boot(payload.source);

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

  state.view = 'all';
  paint();
  renderRail();
  tip('已翻到：' + String(payload.title || '这一页').slice(0, 40));
}

histListEl.addEventListener('click', async (e) => {
  const btn = e.target.closest('.hist-item');
  if (!btn) return;
  const id = btn.dataset.id;
  if (!id) return;
  if (hist.current === id) { setHistoryOpen(false); return; }
  try {
    const r = await fetch('/api/history/' + encodeURIComponent(id), { headers: { accept: 'application/json' } });
    const j = await r.json();
    if (!r.ok || !j.ok || !j.item) throw new Error((j && j.error) || ('HTTP ' + r.status));
    hist.current = id;
    const payload = j.item.payload || {};
    payload.title = j.item.title || payload.title;
    flipTo(() => restorePayload(payload));
    renderHistory();
    // 归档栏留着，方便接着翻下一篇；要收起就再点左上角按钮
  } catch (err) {
    tip('这一页打不开：' + String(err.message || err));
  }
});

(async () => {
  const q = new URLSearchParams(location.search);
  const demo = q.has('demo');
  const runTour = demo && q.get('tour') !== '0';
  aiLoad();
  if (demo) {
    // 演示只读预生成内容：关掉 AI 探测与所有后台补全，避免真调模型、真扣积分
    AI.configured = false;
    seedDemoGloss();
    try { sessionStorage.setItem('evs-tour', '1'); } catch { /* 忽略 */ }
  }
  await Promise.all([loadDict(), demo ? Promise.resolve() : aiStatus()]);
  for (const b of $('seg').querySelectorAll('button[data-mode]')) {
    if (BAND_HINT[b.dataset.mode]) b.title = BAND_HINT[b.dataset.mode];
  }
  boot(q.get('text') || DEMO);
  if (demo) {
    seedDemo();
    $('tip').textContent = '演示模式 · 内容已预生成，不会调用真实 AI';
    if (runTour) setTimeout(startDemoTour, 320);
  } else {
    if (q.get('showcase')) seedShowcase();
    if (q.get('view') === 'all') { state.view = 'all'; renderRail(); }
    // ?mode=mid 单档；?bands=low,out 多个档位叠加（截图与回归用）
    const pick = (q.get('bands') || q.get('mode') || '').split(',').filter((m) => MODES.has(m));
    if (pick.length) applyAuto(new Set(pick));
  }
  setTimeout(() => $('tip').classList.add('hide'), 5200);
})();