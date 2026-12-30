// 日语原文的纯文本处理：归一化、分段、切句、词元偏移。
// 不依赖 DOM，也不依赖分词器实现；offset 全部是 UTF-16，与 Range 一致。

export function normalizeText(input) {
  return String(input ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .normalize('NFC');
}

export function splitParagraphs(text) {
  const src = normalizeText(text);
  const out = [];
  const re = /\n{2,}/g;
  let start = 0;
  let m;
  while ((m = re.exec(src))) {
    push(start, m.index);
    start = re.lastIndex;
  }
  push(start, src.length);
  return out;

  function push(from, to) {
    while (from < to && /\s/.test(src[from])) from++;
    while (to > from && /\s/.test(src[to - 1])) to--;
    if (to > from) out.push({ start: from, end: to, text: src.slice(from, to) });
  }
}

// 句末标点连同收尾引号一起归入本句；省略号按句末处理。
// 日文小数点用「.」，不参与切句。
export function splitSentences(paragraph, offset = 0) {
  const src = String(paragraph ?? '');
  const out = [];
  const re = /[^。！？!?…]+(?:[。！？!?…]+[」』）】〕〉》”’]*)|[^。！？!?…]+$/g;
  let m;
  while ((m = re.exec(src))) {
    const raw = m[0];
    const lead = raw.length - raw.trimStart().length;
    const tail = raw.length - raw.trimEnd().length;
    const start = m.index + lead;
    const end = m.index + raw.length - tail;
    if (end > start) out.push({ start: offset + start, end: offset + end, text: src.slice(start, end) });
  }
  return out;
}

export function buildDocument(text, tokenizer) {
  const normalized = normalizeText(text);
  const paragraphs = splitParagraphs(normalized);
  const sentences = [];
  for (const p of paragraphs) sentences.push(...splitSentences(p.text, p.start));

  const raw = tokenizer && typeof tokenizer.tokenize === 'function' ? tokenizer.tokenize(normalized) : [];
  const tokens = [];
  let cursor = 0;
  for (const t of raw) {
    const surface = String(t && t.surface_form != null ? t.surface_form : '');
    if (!surface) continue;
    const start = cursor;
    const end = start + surface.length;
    cursor = end;
    if (end > normalized.length) break;
    const pos = String(t.pos || '');
    const kind = /^[\s\u3000]+$/.test(surface) ? 'ws' : pos === '記号' ? 'punct' : 'word';
    tokens.push({
      start,
      end,
      surface,
      kind,
      basic: String(t.basic_form || surface),
      reading: String(t.reading || ''),
      pos,
      posDetail: String(t.pos_detail_1 || ''),
      conjType: String(t.conjugated_type || ''),
      conjForm: String(t.conjugated_form || ''),
    });
  }

  // 防御：分词器拼接结果必须与原文等长，否则偏移全部作废。
  const joined = tokens.map((t) => t.surface).join('');
  if (joined !== normalized) {
    throw new Error('tokenizer surface mismatch');
  }

  return {
    text: normalized,
    paragraphs,
    sentences,
    tokens,
    stats: {
      chars: normalized.replace(/\s/g, '').length,
      paragraphs: paragraphs.length,
      sentences: sentences.length,
      words: tokens.filter((t) => t.kind === 'word').length,
    },
  };
}

export function sentenceAt(doc, offset) {
  const pos = clamp(offset, 0, doc.text.length);
  for (const s of doc.sentences) if (pos >= s.start && pos < s.end) return s;
  return doc.sentences[doc.sentences.length - 1] || null;
}

export function paragraphAt(doc, offset) {
  const pos = clamp(offset, 0, doc.text.length);
  for (const p of doc.paragraphs) if (pos >= p.start && pos <= p.end) return p;
  return doc.paragraphs[doc.paragraphs.length - 1] || null;
}

export function trimRange(doc, start, end) {
  let s = clamp(start, 0, doc.text.length);
  let e = clamp(end, 0, doc.text.length);
  if (e < s) [s, e] = [e, s];
  while (s < e && /\s/.test(doc.text[s])) s++;
  while (e > s && /\s/.test(doc.text[e - 1])) e--;
  return { start: s, end: e };
}

export function tokensInRange(doc, start, end) {
  return doc.tokens.filter((t) => t.end > start && t.start < end);
}

export function classifyRange(doc, start, end) {
  const r = trimRange(doc, start, end);
  const words = tokensInRange(doc, r.start, r.end).filter((t) => t.kind === 'word');
  if (!words.length) return { kind: 'empty', words, ...r };

  // 鼠标从词中间开始/结束很常见，选区要先扩到整词，避免截出「京駅」这种半个词。
  const startAt = Math.min(r.start, words[0].start);
  const endAt = Math.max(r.end, words[words.length - 1].end);
  if (words.length === 1) return { kind: 'word', words, start: startAt, end: endAt };

  const first = sentenceAt(doc, words[0].start);
  const last = sentenceAt(doc, words[words.length - 1].start);
  const terminal = /[。！？!?…]/.test(doc.text.slice(startAt, endAt));

  // 跨句：只收开头那一句，不把下一句的前几个词粘进来。
  if (first && last && first.start !== last.start) {
    const sentWords = doc.tokens.filter((t) => t.kind === 'word' && t.start >= first.start && t.end <= first.end);
    return { kind: 'sentence', words: sentWords, start: first.start, end: first.end };
  }

  if (first) {
    const sentWords = doc.tokens.filter((t) => t.kind === 'word' && t.start >= first.start && t.end <= first.end);
    const wholeSentence = sentWords.length > 0
      && words.length === sentWords.length
      && words[0].start === sentWords[0].start
      && words[words.length - 1].end === sentWords[sentWords.length - 1].end;
    // 整句不必带句号；超过 4 个词也不再当短语，按英语选词台的规则落成句子。
    if (wholeSentence || terminal || words.length > 4) {
      return { kind: 'sentence', words: sentWords, start: first.start, end: first.end };
    }
  }

  return { kind: 'phrase', words, start: startAt, end: endAt };
}

export function excerpt(text, max = 88) {
  const src = String(text || '').replace(/\s+/g, ' ').trim();
  return src.length > max ? src.slice(0, max - 1) + '…' : src;
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, Number.isFinite(n) ? n : lo));
}
