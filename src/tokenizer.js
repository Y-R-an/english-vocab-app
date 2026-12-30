/**
 * 结构层分词器（零依赖）。
 *
 * 目标不是"语言学正确"，而是"结果可核对、可回写原文"：
 *   1. 每个 token 带 start/end，text.slice(start, end) 必须逐字等于 token.text；
 *   2. 段落/句子/词三层边界都由本模块给出，上层只消费偏移，不再猜边界；
 *   3. 词形还原与词性来自 lemmatize.js，本模块负责按句内上下文调用它。
 *
 * 已知边界（见 README「已知限制」）：
 *   - 句末缩写（etc. / e.g.）后面如果接大写，会被并入同一句；
 *   - 没有空格的非规范排版（end.The）会被拆成 end / . / The，而不会并进一个词。
 */

import { lemmatize } from './lemmatize.js';

const LETTER_RE = /[A-Za-z\u00C0-\u024F]/;
const isLetter = (c) => c !== undefined && c !== '' && LETTER_RE.test(c);
const isDigit = (c) => c !== undefined && c >= '0' && c <= '9';
const isSpace = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f'
  || c === '\v' || c === '\u00A0' || c === '\u3000';

const TERMINAL = '.。!?\u2026';
const CLOSERS = '"\'”’)]}»';
const OPENERS = '"\'“‘([{«';

/* ------------------------------------------------------------------ 段落 */
export function splitParagraphs(text) {
  const out = [];
  const re = /\n[ \t\r\f\v\u00A0]*\n+/g;
  let pos = 0;
  let m;
  const push = (from, to) => {
    let s = from, e = to;
    while (s < e && isSpace(text[s])) s++;
    while (e > s && isSpace(text[e - 1])) e--;
    if (e > s) out.push({ index: out.length, start: s, end: e, text: text.slice(s, e) });
  };
  while ((m = re.exec(text)) !== null) {
    push(pos, m.index);
    pos = m.index + m[0].length;
  }
  push(pos, text.length);
  return out;
}

/* ------------------------------------------------------------------ 句子 */
function wordEndingAt(text, i, floor) {
  let j = i;
  while (j > floor && (isLetter(text[j - 1]) || text[j - 1] === '.' || text[j - 1] === "'"
    || text[j - 1] === '\u2019')) j--;
  return text.slice(j, i);
}

function shouldBreak(text, i, j, n, pEnd) {
  const prev = text[i - 1];
  const nextChar = text[n];

  // 小数与版本号：3.5 / v1.2
  if (isDigit(prev) && isDigit(text[j])) return false;

  const terminal = text.slice(i, j);
  const isEllipsis = /^[.\u2026]+$/.test(terminal) && (terminal.length >= 2 || terminal === '\u2026');

  if (n >= pEnd) return true;
  if (nextChar === undefined) return true;

  const startsNew = isLetter(nextChar) && /[A-Z\u00C0-\u00DE]/.test(nextChar)
    || OPENERS.includes(nextChar)
    || isDigit(nextChar);

  // 英文原文有时漏写句首大写。单独的句点仍分句，缩写、小数、引语和省略号例外。
  if (terminal === '。') return true;
  const lowercaseStart = terminal === '.' && isSpace(text[j]) && isLetter(nextChar);
  if (!startsNew && !lowercaseStart) {
    // 省略号后面接小写 -> 同一句（"He paused… and left"）
    return false;
  }

  const word = wordEndingAt(text, i, 0);
  // 缩略词：U.S. / e.g. / P.R.C.
  if (/^(?:[A-Za-z]\.)+[A-Za-z]?\.?$/.test(word)) return false;
  // 单个大写字母 + 点：J. K. Rowling
  if (/^[A-Z\u00C0-\u00DE]$/.test(word.replace(/\./g, ''))) return false;
  // 常见缩写后面不切
  if (/^(mr|mrs|ms|dr|prof|st|jr|sr|etc|e\.g|i\.e|vs|fig|no|vol|ch|sec|approx|dept|inc|ltd|co|corp)\.?$/i
    .test(word.toLowerCase().replace(/\.$/, ''))) return false;

  return true;
}

export function splitSentences(text, from, to) {
  const out = [];
  const push = (a, b) => {
    let s = a, e = b;
    while (s < e && isSpace(text[s])) s++;
    while (e > s && isSpace(text[e - 1])) e--;
    if (e > s) out.push({ index: out.length, start: s, end: e, text: text.slice(s, e) });
  };
  let s = from;
  let i = from;
  while (i < to) {
    if (!TERMINAL.includes(text[i])) { i++; continue; }
    let j = i;
    while (j < to && TERMINAL.includes(text[j])) j++;
    let k = j;
    while (k < to && CLOSERS.includes(text[k])) k++;
    let n = k;
    while (n < to && isSpace(text[n])) n++;
    if (shouldBreak(text, i, j, n, to)) {
      push(s, k);
      s = n;
      i = n;
    } else {
      i = k;
    }
  }
  push(s, to);
  return out;
}

/* ------------------------------------------------------------------ 词元 */
function scanWord(text, i, end) {
  let j = i + 1;
  let segLen = 1;
  while (j < end) {
    const c = text[j];
    if (isLetter(c)) { segLen++; j++; continue; }
    if ((c === "'" || c === '\u2019') && isLetter(text[j + 1])) { j += 2; segLen += 2; continue; }
    if ((c === '-' || c === '\u2010' || c === '\u2011') && isLetter(text[j + 1])) { j += 2; segLen += 2; continue; }
    if (c === '.' && segLen <= 2 && isLetter(text[j + 1])) { j += 2; segLen = 1; continue; }
    break;
  }
  // 缩写收尾的点：U.S. / e.g.
  if (text[j] === '.' && /^(?:[A-Za-z]\.)+[A-Za-z]$/.test(text.slice(i, j))) j++;
  return j;
}

function scanNumber(text, i, end) {
  let j = i;
  while (j < end && isDigit(text[j])) j++;
  while (j < end && (text[j] === ',' || text[j] === '.') && isDigit(text[j + 1])) {
    j += 2;
    while (j < end && isDigit(text[j])) j++;
  }
  let k = j;
  while (k < end && isLetter(text[k]) && k - j <= 2) k++;
  if (k > j) j = k;
  if (text[j] === '%') j++;
  return j;
}

const PUNCT_RUN = '.-_=*~!?\u2026';

function scanPunct(text, i, end) {
  const c = text[i];
  let j = i + 1;
  if (PUNCT_RUN.includes(c)) {
    while (j < end && text[j] === c) j++;
  }
  return j;
}

export function tokenizeSentence(text, start, end, dict = null) {
  const tokens = [];
  let i = start;
  let seenWord = false;
  while (i < end) {
    const c = text[i];
    if (isSpace(c)) { i++; continue; }

    let j;
    let kind;
    if (isLetter(c)) {
      j = scanWord(text, i, end); kind = 'word';
    } else if (isDigit(c)) {
      j = scanNumber(text, i, end); kind = 'num';
    } else {
      j = scanPunct(text, i, end); kind = 'punct';
    }

    const slice = text.slice(i, j);
    const tok = { text: slice, start: i, end: j, kind };
    if (kind === 'word') {
      const info = lemmatize(slice, { sentenceInitial: !seenWord, dict });
      tok.lower = info.lower;
      tok.base = info.base;
      tok.pos = info.pos;
      tok.form = info.form;
      tok.rule = info.rule;
      tok.confident = info.confident;
      tok.derivedFrom = info.derivedFrom;
      tok.alt = info.alt;
      tok.possessive = info.possessive;
      tok.capitalized = /^[A-Z\u00C0-\u00DE]/.test(slice);
      seenWord = true;
    } else if (kind === 'num') {
      tok.lower = slice.toLowerCase();
      tok.pos = 'num';
      tok.base = slice;
    } else {
      tok.pos = 'punct';
      tok.base = slice;
    }
    tokens.push(tok);
    i = j;
  }
  tokens.forEach((t, idx) => { t.i = idx; });
  return tokens;
}

/* ------------------------------------------------------------------ 文档 */
export function tokenizeDocument(text, opts = {}) {
  const paragraphs = splitParagraphs(text).map((p) => {
    const sentences = splitSentences(text, p.start, p.end).map((s) => {
      const tokens = tokenizeSentence(text, s.start, s.end, opts.dict || null);
      return Object.assign({}, s, { tokens });
    });
    return Object.assign({}, p, { sentences });
  });

  const tokens = [];
  let globalIdx = 0;
  for (const p of paragraphs) {
    for (const s of p.sentences) {
      for (const t of s.tokens) {
        t.gi = globalIdx++;
        t.paragraph = p.index;
        t.sentence = s.index;
        t.sentenceStart = s.start;
        tokens.push(t);
      }
    }
  }

  const wordTokens = tokens.filter((t) => t.kind === 'word');
  const bases = new Set(wordTokens.map((t) => t.base));
  const unknown = wordTokens.filter((t) => t.pos === '?').length;

  const stats = {
    chars: text.length,
    paragraphs: paragraphs.length,
    sentences: paragraphs.reduce((a, p) => a + p.sentences.length, 0),
    tokens: tokens.length,
    words: wordTokens.length,
    uniqueBases: bases.size,
    unknownTokens: unknown,
    unknownRatio: wordTokens.length ? Number((unknown / wordTokens.length).toFixed(4)) : 0,
  };

  return { text, paragraphs, tokens, stats };
}

/* ------------------------------------------------------------- 词频聚合 */
const CONTENT_POS = new Set(['v', 'n', 'adj', 'adv', 'np', '?']);
const POS_PRIORITY = { n: 0, v: 1, adj: 2, adv: 3, np: 4, '?': 5 };
function topPos(votes) {
  let best = '?';
  let bestN = -1;
  for (const [p, n] of votes) {
    const bp = POS_PRIORITY[best] === undefined ? 99 : POS_PRIORITY[best];
    const cp = POS_PRIORITY[p] === undefined ? 99 : POS_PRIORITY[p];
    if (n > bestN || (n === bestN && cp < bp)) { best = p; bestN = n; }
  }
  return best;
}

export function extractWords(doc, opts = {}) {
  const { minCount = 1, contentOnly = true, posList = null } = opts;
  const map = new Map();
  for (const t of doc.tokens) {
    if (t.kind !== 'word') continue;
    if (t.pos === 'abbrev') continue;
    if (contentOnly && !CONTENT_POS.has(t.pos)) continue;
    if (posList && !posList.includes(t.pos)) continue;
    // 按 base 聚合，pos 用投票解决：同一个词在不同句子里可能被判成名/动，
    // 词表里应当只出现一条，但必须记录票数，界面上能看出来它是歧义词。
    const key = t.base;
    let e = map.get(key);
    if (!e) {
      e = {
        base: t.base, count: 0, posVotes: new Map(),
        surfaces: new Map(), firstGi: t.gi, firstStart: t.start,
        sentence: t.sentence, paragraph: t.paragraph,
        capitalizedOnly: true, forms: new Set(),
      };
      map.set(key, e);
    }
    e.count++;
    e.posVotes.set(t.pos, (e.posVotes.get(t.pos) || 0) + 1);
    e.surfaces.set(t.text, (e.surfaces.get(t.text) || 0) + 1);
    e.forms.add(t.form);
    if (!t.capitalized) e.capitalizedOnly = false;
  }
  const list = [];
  for (const e of map.values()) {
    if (e.count < minCount) continue;
    list.push({
      base: e.base,
      pos: topPos(e.posVotes),
      posVariants: [...e.posVotes.entries()].sort((a, b) => b[1] - a[1]).map(([p]) => p),
      count: e.count,
      surfaces: Object.fromEntries(e.surfaces),
      forms: [...e.forms].filter((f) => f !== 'base'),
      firstGi: e.firstGi,
      firstStart: e.firstStart,
      sentence: e.sentence,
      paragraph: e.paragraph,
      properOnly: e.capitalizedOnly,
    });
  }
  list.sort((a, b) => b.count - a.count || a.base.localeCompare(b.base) || a.pos.localeCompare(b.pos));
  return list;
}

/* ------------------------------------------------------------- 短语候选 */
const MID_FUNCTION = new Set(['det', 'pron', 'conj', 'modal', 'aux', 'rel']);

/**
 * 极简短语候选：连续实词 n-gram（2–4），中间允许介词，首尾必须是实词。
 * 只做"候选"，判定词条价值是后续词表阶段的事。
 */
export function extractPhrases(doc, opts = {}) {
  const { min = 2, max = 4, minCount = 2 } = opts;
  const map = new Map();
  for (const p of doc.paragraphs) {
    for (const s of p.sentences) {
      const words = s.tokens.filter((t) => t.kind === 'word');
      for (let len = min; len <= max; len++) {
        for (let i = 0; i + len <= words.length; i++) {
          const gram = words.slice(i, i + len);
          if (!gram.every((t, k) => k === 0 || k === len - 1
            ? CONTENT_POS.has(t.pos)
            : (CONTENT_POS.has(t.pos) || t.pos === 'prep'))) continue;
          if (gram.some((t) => MID_FUNCTION.has(t.pos))) continue;
          if (gram[0].pos === 'prep' || gram[gram.length - 1].pos === 'prep') continue;
          const surface = gram.map((t) => t.text).join(' ');
          const key = surface.toLowerCase();
          let e = map.get(key);
          if (!e) {
            e = { phrase: surface, text: key, count: 0, pos: gram.map((t) => t.pos), firstGi: gram[0].gi };
            map.set(key, e);
          }
          e.count++;
        }
      }
    }
  }
  const list = [...map.values()].filter((e) => e.count >= minCount);
  list.sort((a, b) => b.count - a.count || b.text.localeCompare(a.text));
  return list;
}

export const POS_LABEL = {
  v: '动词', n: '名词', adj: '形容词', adv: '副词', prep: '介词', conj: '连词',
  pron: '代词', det: '限定词', aux: '助动词', modal: '情态动词', rel: '关系词',
  num: '数词', punct: '标点', abbrev: '缩写', np: '专有名词', '?': '未定',
};
