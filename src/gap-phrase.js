// 按原文的完整词匹配两端。只列边界明确的搭配，其他交给语境判断。
const pairs = [
  ['as', 'as', '和…一样'],
  ['both', 'and', '…和…都'],
  ['either', 'or', '要么…要么…'],
  ['neither', 'nor', '既不…也不…'],
  ['not only', 'but also', '不仅…而且…'],
  ['whether', 'or', '无论…还是…'],
  ['so', 'that', '如此…以至于…'],
  ['such', 'that', '如此…以至于…'],
  ['too', 'to', '太…而不能…'],
  ['take', 'into account', '把…考虑在内'],
  ['take', 'into consideration', '把…考虑在内'],
  ['make', 'clear', '把…说清楚'],
].map(([a, b, zh]) => ({ left: a.split(' '), right: b.split(' '), zh }));

const sameSentence = (a, b) => a.paragraph === b.paragraph && a.sentence === b.sentence;
const matches = (words, start, edge) => edge.every((s, i) => words[start + i]?.text.toLowerCase() === s);

export function localGap(words) {
  if (words.length < 3 || !sameSentence(words[0], words.at(-1))) return null;
  for (const { left, right, zh } of pairs) {
    const head = left.length, tail = right.length;
    if (words.length <= head + tail || !matches(words, words.length - tail, right)) continue;
    const verb = left[0] === 'take' || left[0] === 'make';
    if (matches(words, 0, left) || (verb && words[0].base === left[0])) return { head, tail, zh };
  }
  return null;
}

// gis 只存真正属于短语的词，夹在中间的词仍可独立选中、完整上色。
export function gapPhrase(words, { head, tail }) {
  if (![head, tail].every(n => Number.isInteger(n) && n > 0 && n <= 4) ||
      words.length <= head + tail || !sameSentence(words[0], words.at(-1))) return null;
  const left = words.slice(0, head), right = words.slice(-tail);
  const text = part => part.map(w => w.text).join(' ');
  return {
    text: text(left) + ' … ' + text(right), head, tail,
    gis: [...left, ...right].map(w => w.gi),
    gap: { from: words[0].gi, to: words.at(-1).gi },
  };
}

export function restoreGap(tokens, text, gap) {
  const parts = text.toLowerCase().split(/\s*(?:…|\.{3})\s*/);
  if (parts.length !== 2 || !parts.every(Boolean)) return null;
  const [left, right] = parts.map(s => s.split(/\s+/));
  const sizes = { head: left.length, tail: right.length };
  if (gap && Number.isInteger(gap.from) && Number.isInteger(gap.to) &&
      gap.from >= 0 && gap.to < tokens.length && gap.from < gap.to) {
    const words = tokens.slice(gap.from, gap.to + 1).filter(t => t.kind === 'word');
    if (matches(words, 0, left) && matches(words, words.length - right.length, right)) {
      const found = gapPhrase(words, sizes);
      if (found) return found;
    }
  }
  // 没有位置的旧记录按词界恢复，不能把 was 末尾的 as 当成独立词。
  const words = tokens.filter(t => t.kind === 'word');
  for (let i = 0; i < words.length; i++) {
    if (!matches(words, i, left)) continue;
    for (let j = i + left.length + 1; j <= words.length - right.length; j++) {
      if (!sameSentence(words[i], words[j])) break;
      if (matches(words, j, right)) return gapPhrase(words.slice(i, j + right.length), sizes);
    }
  }
  return null;
}

// 固定表达默认完整保留，有歧义时由用户在选词弹窗里取舍。
const continuous = new Map([
  ['as well as', '以及'], ['as soon as', '一…就…'], ['as long as', '只要'],
  ['as far as', '就…而言'], ['as much as', '多达'], ['as many as', '多达'],
]);

export function recommendPhrase(words) {
  const lower = words.map(w => w.text.toLowerCase());
  const full = continuous.get(lower.join(' '));
  if (full) return { gis: words.map(w => w.gi), zh: full };
  if (words.length >= 5 && sameSentence(words[0], words.at(-1))) {
    for (const [a, b, c, zh] of [
      ['too', 'for', 'to', '对…来说太…而不能…'],
      ['from', 'via', 'to', '从…经由…到…'],
    ]) {
      const middle = lower.indexOf(b, 2);
      if (lower[0] === a && lower.at(-1) === c && middle >= 2 && middle < words.length - 2) {
        return { gis: [words[0].gi, words[middle].gi, words.at(-1).gi], zh };
      }
    }
  }
  const pair = localGap(words);
  return pair ? { gis: gapPhrase(words, pair).gis, zh: pair.zh } : null;
}

// 保存原始拖选范围和逐词选择，支持重复词、任意多段和去掉首尾词。
export function selectedPhrase(doc, words, keep) {
  const segments = [];
  let part = null;
  for (const word of words) {
    if (!keep.has(word.gi)) { part = null; continue; }
    if (!part) { part = []; segments.push(part); }
    part.push(word.gi);
  }
  if (!segments.length) return null;
  const text = segments.map(gis => doc.text.slice(doc.tokens[gis[0]].start,
    doc.tokens[gis.at(-1)].end).replace(/\s+/g, ' ')).join(' … ');
  const gis = segments.flat();
  return { text, gis, segments, gap: { from: words[0].gi, to: words.at(-1).gi, keep: gis } };
}

export function restoreSelection(doc, text, gap) {
  if (!Array.isArray(gap?.keep) || !Number.isInteger(gap.from) || !Number.isInteger(gap.to) ||
      gap.from < 0 || gap.to >= doc.tokens.length || gap.from >= gap.to) return null;
  const words = doc.tokens.slice(gap.from, gap.to + 1).filter(t => t.kind !== 'punct');
  const match = selectedPhrase(doc, words, new Set(gap.keep));
  return match?.text.toLowerCase() === text.toLowerCase() ? match : null;
}

// 先在含标点的原始选区上检查句界，再把部分选中的单词扩展到完整词。
export function classifySelection(doc, from, to) {
  const start = doc.tokens[Math.min(from, to)], end = doc.tokens[Math.max(from, to)];
  if (!start || !end) return { kind: 'empty' };
  if (!sameSentence(start, end)) return { kind: 'crossed' };
  const words = doc.tokens.slice(start.gi, end.gi + 1).filter(t => t.kind !== 'punct');
  if (!words.length) return { kind: 'empty' };
  const sentence = doc.paragraphs[start.paragraph].sentences[start.sentence];
  const whole = sentence.tokens.every(t => t.kind === 'punct' || (t.gi >= start.gi && t.gi <= end.gi));
  if (whole) return { kind: 'sentence', words };
  if (words.length === 1) return { kind: 'word', words };
  if (words.length === 2 && words[1].gi === words[0].gi + 1) return { kind: 'pair', words };
  return { kind: 'picker', words };
}
