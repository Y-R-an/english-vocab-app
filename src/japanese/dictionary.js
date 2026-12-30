// 日语词库查询：只做本地索引、中文释义整理和搜索排序，不联网。
// 词条形状见 scripts/build-jp-dict.mjs：{ id, k, r, p, g, e, lv, a, c }。

const POS_CODES = Object.freeze({
  n: '名词', pn: '代词', adj: '形容词', 'adj-i': '形容词', 'adj-na': '形容动词',
  'adj-no': '连体词', adv: '副词', 'adv-to': '副词', v1: '一段动词', 'v1-s': '一段动词',
  v5: '五段动词', 'v5u': '五段动词', 'v5k': '五段动词', 'v5k-s': '五段动词', 'v5g': '五段动词',
  'v5s': '五段动词', 'v5t': '五段动词', 'v5n': '五段动词', 'v5b': '五段动词', 'v5m': '五段动词',
  'v5r': '五段动词', 'v5r-i': '五段动词', 'v5aru': '五段动词', vs: 'サ变动词', 'vs-i': 'サ变动词',
  'vs-s': 'サ变动词', vi: '自动词', vt: '他动词', exp: '惯用句', int: '感叹词',
  conj: '接续词', prt: '助词', aux: '助动词', num: '数词', ctr: '量词', pref: '前缀',
  suf: '后缀', unc: '未分类', 'n-adv': '副词', 'n-t': '名词', 'n-suf': '后缀',
});

const POS_PREFIX = Object.freeze({
  '他动1': '他动词 · 五段', '他动2': '他动词 · 一段', '他动3': '他动词 · 不规则',
  '自动1': '自动词 · 五段', '自动2': '自动词 · 一段', '自动3': '自动词 · 不规则',
  名: '名词', 形: '形容词', 形动: '形容动词', 副: '副词', 助: '助词', 助动: '助动词',
  接: '接续词', 感: '感叹词', 连体: '连体词', 专: '专有名词', 惯用: '惯用句',
});

const GLOSS_TAG = /^\s*(?:【([^】]+)】|(他动\d|自动\d|专|名|形动|形|副|助动|助|接|感|连体|惯用))\s*/;

export function stripGloss(gloss) {
  return String(gloss || '').replace(GLOSS_TAG, '').trim();
}

export function glossPrefix(gloss) {
  const m = String(gloss || '').match(GLOSS_TAG);
  return m ? String(m[1] || m[2] || '').trim() : '';
}

export function entryHeadword(entry) {
  if (!entry) return '';
  return (entry.k && entry.k[0]) || (entry.r && entry.r[0]) || '';
}

export function entryReading(entry) {
  if (!entry) return '';
  return (entry.r && entry.r[0]) || '';
}

export function entryChineseGloss(entry) {
  return (entry?.g || []).map(stripGloss).filter(Boolean).join('；');
}

export function entryGloss(entry) {
  return entryChineseGloss(entry) || (entry?.e || []).slice(0, 3).join('; ');
}

export function entryPos(entry) {
  if (!entry) return '';
  const prefix = (entry.g || []).map(glossPrefix).find(Boolean);
  if (prefix && POS_PREFIX[prefix]) return POS_PREFIX[prefix];
  const labels = [];
  for (const code of entry.p || []) {
    const label = POS_CODES[code];
    if (label && !labels.includes(label)) labels.push(label);
  }
  return labels.slice(0, 2).join(' · ');
}

export function entryBadges(entry) {
  if (!entry) return [];
  const out = [];
  if (entry.lv) out.push(entry.lv);
  const pos = entryPos(entry);
  if (pos) out.push(pos);
  if (entry.c) out.push('常用');
  if (entry.a) out.push('音调 ' + entry.a);
  return out;
}

export function findEntry(dict, form) {
  if (!dict || !dict.entries) return null;
  const key = String(form || '').trim();
  if (!key) return null;
  const idx = dict.index && Object.prototype.hasOwnProperty.call(dict.index, key) ? dict.index[key] : -1;
  if (Number.isInteger(idx) && idx >= 0 && idx < dict.entries.length) return dict.entries[idx];
  return null;
}

export function lookupToken(dict, token) {
  if (!token) return null;
  const candidates = [token.basic, token.surface, token.reading].filter(Boolean);
  for (const c of candidates) {
    const hit = findEntry(dict, c);
    if (hit) return hit;
  }
  return null;
}

const FORM_WEIGHT = Object.freeze({ N5: 5, N4: 4, N3: 3, N2: 2, N1: 1 });

export function searchDictionary(dict, query, limit = 24) {
  if (!dict || !dict.entries) return [];
  const q = String(query || '').normalize('NFKC').trim();
  if (!q) return [];
  const lower = q.toLowerCase();
  const scored = [];
  for (let i = 0; i < dict.entries.length; i++) {
    const entry = dict.entries[i];
    const forms = [...(entry.k || []), ...(entry.r || [])];
    let score = 0;
    if (forms.some((f) => f === q)) score = 100;
    else if (forms.some((f) => f.startsWith(q))) score = 80;
    else if (forms.some((f) => f.includes(q))) score = 55;
    else if ((entry.g || []).some((g) => stripGloss(g) === q)) score = 90;
    else if ((entry.g || []).some((g) => stripGloss(g).startsWith(q))) score = 75;
    else if ((entry.g || []).some((g) => stripGloss(g).includes(q))) score = 35;
    else if ((entry.e || []).some((e) => String(e).toLowerCase().includes(lower))) score = 25;
    else continue;
    score += (FORM_WEIGHT[entry.lv] || 0) + (entry.c ? 2 : 0);
    scored.push({ entry, score });
  }
  scored.sort((a, b) => b.score - a.score || entryHeadword(a.entry).length - entryHeadword(b.entry).length);
  const seen = new Set();
  const out = [];
  for (const item of scored) {
    if (seen.has(item.entry.id)) continue;
    seen.add(item.entry.id);
    out.push(item.entry);
    if (out.length >= limit) break;
  }
  return out;
}

const CONJ_FORM = Object.freeze({
  未然形: '未然形', 連用形: '连用形', 終止形: '终止形', 連体形: '连体形',
  仮定形: '假定形', 命令形: '命令形', 意志推量形: '意志推量形', 基本形: '基本形',
  已然形: '已然形',
});

const POS_LABELS = Object.freeze({
  名詞: '名词', 動詞: '动词', 形容詞: '形容词', 形容動詞: '形容动词', 副詞: '副词',
  連体詞: '连体词', 接続詞: '接续词', 感動詞: '感叹词', 助詞: '助词', 助動詞: '助动词',
  接頭詞: '前缀', 接尾詞: '后缀', 記号: '符号', フィラー: '填充词', その他: '其他',
});

export function tokenPosLabel(token) {
  if (!token) return '';
  if (token.kind === 'punct') return '标点';
  const base = POS_LABELS[token.pos] || token.pos || '';
  const detail = token.posDetail && token.posDetail !== '*' && POS_LABELS[token.posDetail]
    ? POS_LABELS[token.posDetail]
    : '';
  return detail && detail !== base ? base + ' · ' + detail : base;
}

export function tokenConjLabel(token) {
  if (!token) return '';
  const form = CONJ_FORM[token.conjForm] || token.conjForm;
  if (!form || form === '*' || form === '基本形') return '';
  return form;
}

export function tokenReading(token) {
  return String(token && token.reading ? token.reading : '');
}

export function isContentToken(token) {
  return Boolean(token && token.kind === 'word' && token.pos !== '記号');
}
