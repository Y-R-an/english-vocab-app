// 词频来源：决定「Level 0–4 从哪套词频来」，以及五档各自怎么解释。
// 选词台只认这份注册表；新增一套词频（比如「用户历史记录里出现过的词」）只要写一个 def
// 再 registerFreqSource()，界面上的来源按钮会自动多一个，其它逻辑不用改。
export const BAND_KEYS = ['base', 'low', 'mid', 'high', 'out'];
export const BAND_NAME = { base: 'Level 0', low: 'Level 1', mid: 'Level 2', high: 'Level 3', out: 'Level 4' };
export const BAND_MARK = { base: '0', low: '1', mid: '2', high: '3', out: '*' };

const SOURCES = new Map();
const ORDER = [];

/**
 * 注册一个词频来源。
 * def = {
 *   id, label, hint,
 *   band(base) -> 'base' | 'low' | 'mid' | 'high' | 'out',
 *   bandDesc: { base, low, mid, high, out },      // 五档各一句说明，界面 tooltip 用
 *   freqOf(base) -> object | null,                // 结构化词频数据，随清单一起带走
 * }
 */
export function registerFreqSource(def) {
  if (!def || !def.id) throw new TypeError('词频来源缺少 id');
  if (typeof def.band !== 'function') throw new TypeError('词频来源缺少 band(base)');
  if (!SOURCES.has(def.id)) ORDER.push(def.id);
  SOURCES.set(def.id, def);
  return def;
}

export function freqSource(id) {
  return SOURCES.get(id) || null;
}

export function freqSourceList() {
  return ORDER.map((id) => SOURCES.get(id));
}

/**
 * 高考真题词频：2010–2024 阅读 + 完形 208 篇，出现过且按频次排名四等分。
 * 词频表没加载（levels 为空）时退回 dict.bandOf 的 zipf 档，别让整页失去档位。
 */
export function gaokaoSource({ dict = null, freq = {}, levels = new Map() } = {}) {
  const freqOf = (base) => {
    const f = freq[String(base || '').toLowerCase()];
    if (!f || !f.count) return null;
    return {
      count: f.count, passages: f.passages,
      years: f.years || {}, yearCount: Object.keys(f.years || {}).length,
      first: f.first, last: f.last, forms: f.forms || {},
    };
  };
  return {
    id: 'gaokao',
    label: '高考',
    hint: '2010–2024 高考阅读 + 完形，208 篇',
    band(base) {
      if (!levels.size) return dict ? dict.bandOf(base) : null;
      const key = String(base || '').toLowerCase();
      const f = freq[key];
      if (!f || !f.count) return 'out';
      const level = levels.get(key);
      return level == null ? 'out' : BAND_KEYS[level];
    },
    bandDesc: {
      base: '真题词频排名前 25%',
      low: '真题词频排名 25%–50%',
      mid: '真题词频排名 50%–75%',
      high: '真题词频排名后 25%',
      out: '208 篇真题里没出现（含词库没收录的），默认不圈',
    },
    freqOf,
  };
}

/**
 * 通用词频：wordfreq（多语料融合）的 zipf 分数，越大越常见（the ≈ 7.7，know ≈ 6.1）。
 * 阈值与 src/dict.js 的 BAND_ZIPF 一致，这样「通用」的 Level 0–3 与词库层的旧档位对得上。
 */
export function generalSource({ dict = null } = {}) {
  const T = { base: 5.1, low: 4.7, mid: 4.1 };
  const zipfOf = (base) => (dict ? dict.zipfOf(base) : 0);
  return {
    id: 'general',
    label: '通用',
    hint: 'wordfreq 多语料词频，the ≈ 7.7',
    band(base) {
      const z = zipfOf(base);
      if (!z) return 'out';
      return z >= T.base ? 'base' : z >= T.low ? 'low' : z >= T.mid ? 'mid' : 'high';
    },
    bandDesc: {
      base: 'zipf ≥ 5.1，最常用的一档',
      low: 'zipf 4.7–5.1',
      mid: 'zipf 4.1–4.7',
      high: 'zipf < 4.1，较少见',
      out: '通用词频表里没有（含词库没收录的），默认不圈',
    },
    freqOf(base) {
      const z = zipfOf(base);
      return z ? { zipf: z } : null;
    },
  };
}
