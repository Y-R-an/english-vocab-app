export const EXAM_DIRECTIONS = [
  ['jp-zh', '日译中'],
  ['zh-jp', '中译日'],
  ['cloze', '句子挖空'],
];

export function examSettings(pick, saved = {}) {
  const direction = EXAM_DIRECTIONS.some(([id]) => id === saved?.direction)
    && (saved.direction !== 'cloze' || pick.kind === 's') ? saved.direction : 'jp-zh';
  const meaning = typeof saved?.meaning === 'string' ? saved.meaning.slice(0, 500) : '';
  const marked = Array.isArray(saved?.marks) ? new Set(saved.marks) : new Set();
  const marks = pick.kind === 's' ? pick.words.filter((word) => marked.has(word.start)).map((word) => word.start) : [];
  return { direction, meaning, marks };
}

export function referenceMeaning(pick) {
  return pick.exam.meaning.trim() || pick.aiGloss || pick.referenceGloss || '';
}

export function examIssue(pick) {
  if (pick.exam.direction === 'zh-jp' && !referenceMeaning(pick)) return '请填写中文提示';
  if (pick.exam.direction === 'cloze' && !pick.exam.marks.length) return '请标记至少一个挖空词';
  return '';
}

export function clozeParts(pick) {
  const parts = [];
  const marks = new Set(pick.exam.marks);
  let cursor = 0;
  for (const token of pick.words) {
    if (!marks.has(token.start)) continue;
    const start = token.start - pick.start;
    const end = token.end - pick.start;
    parts.push({ text: pick.text.slice(cursor, start) }, { blank: true });
    cursor = end;
  }
  parts.push({ text: pick.text.slice(cursor) });
  return parts;
}
