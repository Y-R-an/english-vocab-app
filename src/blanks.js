// 句子留空的默认口径：别把一句挖成筛子。
// 一句最多 3 个「清单里的词」+ 2 个介词/代词/关系词；
// 清单词按档位难的优先（Level 4 > 3 > 2 > 1 > 0），同档按出现顺序。
// 冠词/助动词/情态词这类只承担语法功能的词，即使被选中也不当实词挖。
// 用户可以在考查编辑器里逐个点，显式勾选优先，不受这里的上限约束。
const BAND_RANK = { base: 0, low: 1, mid: 2, high: 3, out: 4 };
const FUNC_POS = new Set(['det', 'prep', 'pron', 'conj', 'aux', 'modal', 'rel', 'num']);
export const MAX_WORD_BLANKS = 3;
export const MAX_FUNC_BLANKS = 2;

export function pickSentenceBlanks(toks, opts = {}) {
  const bandOf = opts.bandOf || (() => null);
  const wantFunc = opts.wantFunc !== false;
  const maxWords = opts.maxWords == null ? MAX_WORD_BLANKS : opts.maxWords;
  const maxFunc = opts.maxFunc == null ? MAX_FUNC_BLANKS : opts.maxFunc;
  const words = [];
  const funcs = [];
  (toks || []).forEach((t, i) => {
    if (!t || t.kind !== 'word') return;
    if (FUNC_POS.has(t.pos)) {
      if (wantFunc && (t.pos === 'prep' || t.pos === 'pron' || t.pos === 'rel')) funcs.push(i);
      return;
    }
    const base = t.base || String(t.text || '').toLowerCase();
    const band = bandOf(base);
    if (band) words.push({ i, rank: BAND_RANK[band] || 0 });
  });
  words.sort((a, b) => b.rank - a.rank || a.i - b.i);
  const picks = new Set(words.slice(0, maxWords).map((x) => x.i));
  for (let n = 0, k = 0; k < funcs.length && n < maxFunc; k++) {
    if (picks.has(funcs[k])) continue;
    picks.add(funcs[k]);
    n++;
  }
  return picks;
}
