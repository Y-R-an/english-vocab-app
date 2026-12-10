// 把「真题里出现过的词」按词频排名切成四等份。
// 不按次数阈值切：5,510 个词里有 2,575 个只出现 1 次，按阈值切会让 Level 3 装下一半。
// 同频词依次按出现篇数、年份跨度、首现年份、字母序排，保证同一批数据每次切出来一样。
export const FREQ_LEVEL_PARTS = 4;

const yearCount = (v) => Object.keys((v && v.years) || {}).length;

export function rankFrequencyWords(words) {
  return Object.entries(words || {})
    .filter(([, v]) => v && Number(v.count) > 0)
    .sort((a, b) => {
      const x = a[1], y = b[1];
      return (y.count - x.count)
        || ((y.passages || 0) - (x.passages || 0))
        || (yearCount(y) - yearCount(x))
        || ((x.first || 9999) - (y.first || 9999))
        || a[0].localeCompare(b[0]);
    });
}

export function buildFreqLevels(words, parts = FREQ_LEVEL_PARTS) {
  const entries = rankFrequencyWords(words);
  const p = Math.max(1, Math.floor(parts));
  const n = entries.length;
  const levels = new Map();
  if (!n) return levels;
  entries.forEach(([base], i) => {
    levels.set(base, Math.min(p - 1, Math.floor((i * p) / n)));
  });
  return levels;
}
