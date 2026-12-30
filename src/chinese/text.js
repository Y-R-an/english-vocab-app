/**
 * 语文工作台的文本层：只做结构切分与偏移，不判断文学价值。
 *
 * 约束和英语 tokenizer 一致：每个 token 的 start/end 都是 UTF-16 偏移，
 * text.slice(start, end) 必须逐字等于 token.text。原文不重排、不改写。
 */

const HAN_RE = /\p{Script=Han}/u;
const PUNCT_RE = /^[\p{P}\p{S}]+$/u;
const WS_RE = /^\s+$/u;
const LATIN_RE = /[A-Za-z\u00C0-\u024F]/;

const SENTENCE_END = new Set(['。', '！', '？', '!', '?', '…']);
const CLOSERS = new Set(['”', '’', '」', '』', '）', ')', '】', '》', '〉', '」', '』', '"', "'"]);
const SOFT_NEXT = new Set(['，', '、', '；', '：', ',', ';', ':']);

export const HAN = 'han';

export function normalizeText(input) {
  return String(input == null ? '' : input)
    .replace(/\r\n?/g, '\n')
    .normalize('NFC');
}

export function isHanChar(ch) {
  return typeof ch === 'string' && ch.length > 0 && HAN_RE.test(ch);
}

export function splitParagraphs(text) {
  const out = [];
  const re = /\n[ \t\f\v\u00A0]*\n+/g;
  let pos = 0;
  let m;
  const push = (from, to) => {
    let s = from;
    let e = to;
    while (s < e && /\s/.test(text[s])) s++;
    while (e > s && /\s/.test(text[e - 1])) e--;
    if (e > s) out.push({ index: out.length, start: s, end: e, text: text.slice(s, e) });
  };
  while ((m = re.exec(text)) !== null) {
    push(pos, m.index);
    pos = m.index + m[0].length;
  }
  push(pos, text.length);
  return out;
}

function isDecimalDot(text, i, end) {
  if (text[i] !== '.') return false;
  return i > 0 && i + 1 < end && /[0-9]/.test(text[i - 1]) && /[0-9]/.test(text[i + 1]);
}

export function splitSentences(text, from, to) {
  const out = [];
  const push = (a, b) => {
    let s = a;
    let e = b;
    while (s < e && /\s/.test(text[s])) s++;
    while (e > s && /\s/.test(text[e - 1])) e--;
    if (e > s) out.push({ index: out.length, start: s, end: e, text: text.slice(s, e) });
  };

  let start = from;
  let i = from;
  while (i < to) {
    const ch = text[i];
    const terminal = SENTENCE_END.has(ch) || (ch === '.' && !isDecimalDot(text, i, to));
    if (!terminal) { i++; continue; }

    let j = i + 1;
    if (ch === '.') {
      while (j < to && text[j] === '.') j++;
    } else {
      while (j < to && SENTENCE_END.has(text[j])) j++;
    }
    let k = j;
    while (k < to && CLOSERS.has(text[k])) k++;
    const next = k < to ? text[k] : '';
    // 收尾引号后如果还是逗号/分号，说明这句没完。
    if (next && SOFT_NEXT.has(next)) { i = k; continue; }

    push(start, k);
    start = k;
    i = k;
  }
  push(start, to);
  return out;
}

function segmentSlice(text, start, end) {
  const slice = text.slice(start, end);
  const segs = [];
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    try {
      const seg = new Intl.Segmenter('zh-Hans', { granularity: 'word' });
      for (const item of seg.segment(slice)) {
        segs.push({ index: start + item.index, text: item.segment });
      }
    } catch { /* 回退到逐字 */ }
  }
  if (!segs.length) {
    for (let i = 0; i < slice.length; i++) segs.push({ index: start + i, text: slice[i] });
  }
  return segs;
}

function kindOf(s) {
  if (!s) return 'other';
  if (WS_RE.test(s)) return 'ws';
  if (PUNCT_RE.test(s)) return 'punct';
  if (HAN_RE.test(s)) return 'han';
  if (/^[0-9０-９]+(?:[.,，][0-9０-９]+)*%?$/.test(s)) return 'num';
  if (LATIN_RE.test(s)) return 'word';
  return 'other';
}

function sentenceIndexAt(paragraph, start) {
  for (const s of paragraph.sentences) if (start >= s.start && start < s.end) return s.index;
  return paragraph.sentences.length ? paragraph.sentences[paragraph.sentences.length - 1].index : 0;
}

export function tokenizeParagraph(text, paragraph) {
  const tokens = [];
  const raw = segmentSlice(text, paragraph.start, paragraph.end);
  let cursor = paragraph.start;
  for (const seg of raw) {
    if (seg.index > cursor) {
      tokens.push({ text: text.slice(cursor, seg.index), start: cursor, end: seg.index, kind: 'other' });
    }
    if (seg.index < cursor) continue; // 理论上不会发生，防重叠
    const s = seg.index;
    const e = s + seg.text.length;
    if (e > paragraph.end) continue;
    tokens.push({ text: seg.text, start: s, end: e, kind: kindOf(seg.text) });
    cursor = e;
  }
  if (cursor < paragraph.end) {
    tokens.push({ text: text.slice(cursor, paragraph.end), start: cursor, end: paragraph.end, kind: 'other' });
  }
  return tokens.map((t, idx) => Object.assign(t, {
    i: idx,
    paragraph: paragraph.index,
    sentence: sentenceIndexAt(paragraph, t.start),
  }));
}

export function tokenizeDocument(input) {
  const text = normalizeText(input);
  const paragraphs = splitParagraphs(text).map((p) => {
    const sentences = splitSentences(text, p.start, p.end).map((s) => Object.assign({}, s));
    const paragraph = Object.assign({}, p, { sentences });
    const tokens = tokenizeParagraph(text, paragraph);
    return Object.assign(paragraph, { tokens });
  });

  const tokens = [];
  let gi = 0;
  for (const p of paragraphs) {
    for (const t of p.tokens) {
      t.gi = gi++;
      tokens.push(t);
    }
  }

  let hanChars = 0;
  for (const ch of text) if (HAN_RE.test(ch)) hanChars++;
  const stats = {
    chars: text.length,
    paragraphs: paragraphs.length,
    sentences: paragraphs.reduce((a, p) => a + p.sentences.length, 0),
    tokens: tokens.length,
    hanChars,
    hanRatio: text.length ? Number((hanChars / text.length).toFixed(3)) : 0,
  };
  return { text, paragraphs, tokens, stats };
}

export function sentenceAt(doc, offset) {
  const n = Math.max(0, Math.min(doc.text.length, Number(offset) || 0));
  for (const p of doc.paragraphs) {
    if (n < p.start || n > p.end) continue;
    for (const s of p.sentences) if (n >= s.start && n <= s.end) return s;
    return p.sentences[p.sentences.length - 1] || null;
  }
  return null;
}

export function paragraphAt(doc, offset) {
  const n = Math.max(0, Math.min(doc.text.length, Number(offset) || 0));
  for (const p of doc.paragraphs) if (n >= p.start && n <= p.end) return p;
  return doc.paragraphs[doc.paragraphs.length - 1] || null;
}

export function trimRange(doc, start, end) {
  let a = Math.max(0, Math.min(doc.text.length, Number(start) || 0));
  let b = Math.max(a, Math.min(doc.text.length, Number(end) || 0));
  while (a < b && /\s/.test(doc.text[a])) a++;
  while (b > a && /\s/.test(doc.text[b - 1])) b--;
  return { start: a, end: b, text: doc.text.slice(a, b) };
}

/**
 * 只按“选中了什么”做结构判断，不猜用户想问什么。
 * 文言/鉴赏由界面上的类型按钮显式指定，避免把普通句子误判成文言。
 */
export function classifySelection(input) {
  const text = normalizeText(input);
  let han = 0;
  for (const ch of text) if (HAN_RE.test(ch)) han++;
  const length = text.length;
  const terminal = /[。！？!?…]$/.test(text.trim());
  const hasNewline = /\n/.test(text.trim());
  const hasComma = /[，、；：,;:]/.test(text);

  let kind = 'sentence';
  let scope = 'sentence';
  if (han === 1 && length === 1) kind = 'character';
  else if (han > 0 && han <= 12 && !terminal && !hasNewline) kind = 'lexical';
  else if (length > 140 || hasNewline) { kind = 'sentence'; scope = 'paragraph'; }
  else if (!terminal && !hasComma && length <= 24 && han > 0) kind = 'lexical';

  const taskByKind = { character: 'character', lexical: 'lexical', sentence: 'sentence' };
  return {
    kind,
    scope,
    hanChars: han,
    length,
    terminal,
    task: taskByKind[kind] || 'sentence',
  };
}

/** 原文里的第一句，给标题/示例用；不引入省略号以外的改写。 */
export function firstSentence(text) {
  const doc = tokenizeDocument(text);
  const p = doc.paragraphs[0];
  const s = p && p.sentences[0];
  return s ? s.text : '';
}

export function excerpt(text, max = 36) {
  const s = normalizeText(text).replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  return s.slice(0, max - 1) + '…';
}
