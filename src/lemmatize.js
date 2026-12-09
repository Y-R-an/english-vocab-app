/**
 * 规则词形还原 + 词性推断。
 *
 * 设计取舍：
 * - 只做「屈折变化」（复数/三单/过去式/过去分词/现在分词/比较级/最高级/所有格/否定缩写），
 *   不做「派生」（-ly/-ness/-tion/-ment 等）。派生词在高考词表里通常单独成条
 *   （quick 与 quickly 都考），所以只记录 derivedFrom，方便后续做「同族合并」，而不是现在强并。
 * - 不做上下文词性消歧（那是 wink/模型的事）。这里给出「结果 + 依据 + 是否歧义」，
 *   让上层界面能解释「为什么判成名词」，也方便人工改。
 * - 歧义时不假装确定：pos 可能返回 '?'，同时带 candidates。
 */

import {
  CLOSED, ABBREVIATIONS, IRREGULAR, IRREGULAR_BASES, IRREGULAR_ALT,
  NOT_PLURAL_S, NOT_GERUND_ING, NOT_PAST_ED,
  VERBS, NOUNS, ADJS, COMMON_BASES, CONTRACTIONS, LEMMA_OVERRIDES,
} from './lexicon.js';

const known = (w) => COMMON_BASES.has(w) || IRREGULAR_BASES.has(w) || CLOSED.has(w);

const DERIV_SUFFIX = [
  ['ly', ADJS], ['ness', ADJS], ['ment', VERBS], ['tion', VERBS], ['sion', VERBS],
  ['ity', ADJS], ['ful', NOUNS], ['less', NOUNS], ['able', VERBS], ['ous', NOUNS],
  ['ive', VERBS], ['ize', ADJS], ['ise', ADJS],
];

const ADJ_ONLY = new Set(ADJS);

const INITIALISM_RE = /^(?:[A-Za-z]\.){1,}[A-Za-z]?\.?$/;

// 释义开头的词性缩写：vt./vi./v./n./a./ad./prep./conj./pron./num.
function posFromGloss(tr) {
  const head = String(tr || '').trim().slice(0, 12).toLowerCase();
  if (/^(vt|vi|v|aux)\./.test(head)) return 'v';
  if (/^n\./.test(head)) return 'n';
  if (/^(a|adj|s)\./.test(head)) return 'adj';
  if (/^(ad|adv|r)\./.test(head)) return 'adv';
  if (/^prep\./.test(head)) return 'prep';
  if (/^conj\./.test(head)) return 'conj';
  if (/^pron\./.test(head)) return 'pron';
  if (/^num\./.test(head)) return 'num';
  return null;
}

function guessPOS(w, dict) {
  const tags = CLOSED.get(w);
  if (tags && tags.length) return { pos: tags[0], candidates: tags.slice(), rule: 'closed-class' };

  const inV = VERBS.has(w), inN = NOUNS.has(w), inA = ADJS.has(w);
  const hit = [inV && 'v', inN && 'n', inA && 'adj'].filter(Boolean);
  if (hit.length === 1) return { pos: hit[0], candidates: hit, rule: 'dictionary' };

  let pos = '?';
  if (/(?:tion|sion|ment|ness|ity|ance|ence|ship|hood|ism|ist|ics)$/.test(w)) pos = 'n';
  else if (/(?:ous|ful|less|able|ible|ive|al|ic|ish|ary|ent|ant)$/.test(w)) pos = 'adj';
  else if (/ly$/.test(w) && w.length > 3) pos = 'adv';
  else if (/ed$/.test(w) && w.length > 4) pos = 'v';
  else if (/ing$/.test(w) && w.length > 5) pos = 'v';

  if (hit.length > 1) {
    const order = ['n', 'v', 'adj'];
    const preferred = order.find((x) => hit.includes(x)) || hit[0];
    return { pos: preferred, candidates: hit, rule: 'ambiguous-dictionary' };
  }
  if (pos === '?' && dict) {
    // 一级：ECDT 带标签词表里现成的词性
    if (dict.posOf) {
      const tagPos = dict.posOf(w);
      if (tagPos) return { pos: tagPos, candidates: [tagPos], rule: 'dict-tag' };
    }
    // 二级：从高考词条释义开头读词性（vt./n./a.）
    const entry = dict.lookup ? dict.lookup(w) : null;
    const gpos = entry ? posFromGloss(entry.tr) : null;
    if (gpos) return { pos: gpos, candidates: [gpos], rule: 'dict-gloss' };
  }
  return { pos, candidates: pos === '?' ? [] : [pos], rule: 'suffix' };
}

function nounPluralCandidates(w) {
  const out = [];
  if (w.length < 3) return out;
  if (w.endsWith('ies') && w.length > 4) out.push([w.slice(0, -3) + 'y', 'plural-ies']);
  if (w.endsWith('ves') && w.length > 4) {
    out.push([w.slice(0, -3) + 'f', 'plural-ves']);
    out.push([w.slice(0, -3) + 'fe', 'plural-ves']);
  }
  if (w.endsWith('es')) out.push([w.slice(0, -1), 'plural-es']);
  if (w.endsWith('es')) out.push([w.slice(0, -2), 'plural-es']);
  if (w.endsWith('s') && !w.endsWith('ss')) out.push([w.slice(0, -1), 'plural-s']);
  return out;
}

function pastCandidates(w) {
  const out = [];
  if (w.length < 4) return out;
  if (w.endsWith('ied')) out.push([w.slice(0, -3) + 'y', 'past-ied']);
  if (/([bdgklmnprt])\1ed$/.test(w)) out.push([w.slice(0, -3), 'past-double']);
  if (w.endsWith('ed')) {
    out.push([w.slice(0, -2), 'past-ed']);
    out.push([w.slice(0, -1), 'past-ed-silent-e']);
  }
  return out;
}

function ingCandidates(w) {
  const out = [];
  if (w.length < 5) return out;
  if (w.endsWith('ying')) {
    out.push([w.slice(0, -4) + 'ie', 'ing-ying-ie']);
    out.push([w.slice(0, -4) + 'y', 'ing-ying-y']);
  }
  if (/([bdgklmnprt])\1ing$/.test(w)) out.push([w.slice(0, -4), 'ing-double']);
  if (w.endsWith('ing')) {
    out.push([w.slice(0, -3), 'ing']);
    out.push([w.slice(0, -3) + 'e', 'ing-silent-e']);
  }
  return out;
}

function compareCandidates(w) {
  const out = [];
  if (w.endsWith('iest')) out.push([w.slice(0, -4) + 'y', 'superlative-iest']);
  if (w.endsWith('ier')) out.push([w.slice(0, -3) + 'y', 'comparative-ier']);
  if (/([bdgklmnprt])\1est$/.test(w)) out.push([w.slice(0, -4), 'compare-double']);
  if (/([bdgklmnprt])\1er$/.test(w)) out.push([w.slice(0, -3), 'compare-double']);
  if (w.endsWith('est') && w.length > 5) out.push([w.slice(0, -3), 'superlative']);
  if (w.endsWith('er') && w.length > 4) out.push([w.slice(0, -2), 'comparative']);
  return out;
}

export function lemmatize(surface, ctx = {}) {
  const raw = surface;
  const lower = surface.toLowerCase();
  const result = {
    text: raw, lower, base: lower, form: 'base', pos: '?', candidates: [],
    rule: 'identity', confident: true, derivedFrom: null, alt: null,
    possessive: false, ambiguous: false,
  };

  // 所有格与缩写撇号：students' / student's / John's
  let core = lower;
  if (/['\u2019]s$/.test(lower) && lower.length > 2) {
    core = lower.slice(0, -2);
    result.possessive = true;
  } else if (/['\u2019]$/.test(lower) && lower.length > 2) {
    core = lower.slice(0, -1);
    result.possessive = true;
  }

  if (CONTRACTIONS.has(core) || CONTRACTIONS.has(lower)) {
    result.base = CONTRACTIONS.get(core) || CONTRACTIONS.get(lower);
    result.form = 'contraction';
    result.rule = 'contraction';
    const g = guessPOS(result.base, ctx.dict);
    result.pos = g.pos; result.candidates = g.candidates;
    return result;
  }

  // 否定缩写：don't / didn't / isn't / wouldn't ...
  if (/n['\u2019]t$/.test(core) && core.length > 3) {
    const stem = core.slice(0, -3);
    const inner = lemmatize(stem, { sentenceInitial: false });
    result.base = inner.base;
    result.form = 'negative-contraction';
    result.rule = 'n-t';
    result.pos = inner.pos === '?' ? 'aux' : inner.pos;
    result.candidates = inner.candidates;
    return result;
  }

  // 'm / 're / 've / 'll / 'd 这类通用缩写
  const GENERIC_CONTR = [
    [/['\u2019]m$/, 'be', 'am'],
    [/['\u2019]re$/, 'be', 'are'],
    [/['\u2019]ve$/, 'have', 'have'],
    [/['\u2019]ll$/, 'will', 'will'],
    [/['\u2019]d$/, 'would', 'would'],
  ];
  for (const [re, base, form] of GENERIC_CONTR) {
    if (re.test(core)) {
      result.base = base;
      result.form = 'contraction';
      result.rule = 'contraction-' + form;
      result.pos = base === 'will' || base === 'would' ? 'modal' : 'aux';
      result.candidates = [result.pos];
      return result;
    }
  }

  // 连字符复合词：well-known / mother-in-law，整体保留，词性看右侧成分
  if (core.indexOf('-') > 0 && !core.startsWith('-') && !core.endsWith('-')) {
    const parts = core.split('-');
    const last = parts[parts.length - 1];
    const inner = lemmatize(last, { sentenceInitial: false });
    const LEAD = new Set(['well', 'ill', 'self', 'half', 'full', 'low', 'high', 'long', 'short',
      'hard', 'soft', 'easy', 'deep', 'wide', 'fast', 'slow', 'new', 'old', 'good', 'bad', 'big', 'small']);
    result.base = core;
    result.form = 'compound';
    result.rule = 'compound';
    result.pos = LEAD.has(parts[0]) ? 'adj' : (inner.pos === '?' ? 'n' : inner.pos);
    result.candidates = [result.pos];
    return result;
  }

  const noDots = core.replace(/\./g, '');
  if (ABBREVIATIONS.has(core) || ABBREVIATIONS.has(noDots)) {
    result.base = core.replace(/\.$/, ''); result.form = 'abbreviation'; result.pos = 'abbrev';
    result.rule = 'abbreviation';
    return result;
  }
  if (INITIALISM_RE.test(raw)) {
    result.base = core.replace(/\.$/, '');
    result.form = 'initialism';
    result.pos = 'abbrev';
    result.rule = 'initialism';
    return result;
  }

  if (IRREGULAR.has(core)) {
    result.base = IRREGULAR.get(core);
    result.form = 'irregular';
    result.rule = 'irregular-table';
    const g = guessPOS(result.base, ctx.dict);
    result.pos = g.pos; result.candidates = g.candidates;
    result.ambiguous = g.rule === 'ambiguous-dictionary';
    // 不规则表只知道原形，词性仍是猜的：-ing/-ed 形式优先按动词处理
    if (result.pos === '?' || (result.ambiguous && result.candidates.includes('v'))) {
      if (/ing$/.test(core) || /ed$/.test(core)) {
        result.pos = 'v';
        result.ambiguous = false;
      }
    }
    if (IRREGULAR_ALT[core]) result.alt = IRREGULAR_ALT[core];
    return result;
  }

  if (CLOSED.has(core)) {
    result.base = core;
    const g = guessPOS(core);
    result.pos = g.pos;
    result.candidates = g.candidates;
    result.rule = 'closed-class';
    return result;
  }

  // 词典层：ECDICT lemma 表（18 万词形，BNC 语料整理）。
  // 手写表管不规则与缩略；这一层管「规则拼不出来但语料里确实存在」的形态，
  // 例如 dissolved -> dissolve、emissions -> emission、went -> go。
  if (ctx.dict && !LEMMA_OVERRIDES.has(core)) {
    const lb = ctx.dict.lemmaOf(core);
    if (lb && lb.length > 1) {
      result.base = lb;
      result.form = 'lemma-list';
      result.rule = 'lemma-list';
      const g = guessPOS(lb, ctx.dict);
      result.pos = g.pos;
      result.candidates = g.candidates;
      result.ambiguous = g.rule === 'ambiguous-dictionary';
      result.confident = g.pos !== '?';
      return result;
    }
  }

  const tries = [];
  if (!NOT_PLURAL_S.has(core)) tries.push(...nounPluralCandidates(core).map((t) => [t[0], t[1], 'plural']));
  if (!NOT_PAST_ED.has(core)) tries.push(...pastCandidates(core).map((t) => [t[0], t[1], 'past']));
  if (!NOT_GERUND_ING.has(core)) tries.push(...ingCandidates(core).map((t) => [t[0], t[1], 'ing']));
  tries.push(...compareCandidates(core).map((t) => [t[0], t[1], 'compare']));

  // 收词标准：本地词表命中，或 ECDICT 里确有此词。
  // 注意不能用 dict.has()（形变表的键里混着 clos/trad 这类残缺词条），那会把 closing 还原成 clos。
  const accept = (cand) => known(cand) || (ctx.dict && ctx.dict.isWord && ctx.dict.isWord(cand));
  const verbish = (cand) => VERBS.has(cand) || IRREGULAR_BASES.has(cand) ||
    (ctx.dict && ctx.dict.posOf && ctx.dict.posOf(cand) === 'v');

  // 两轮：先只要动词搭配（-ing/-ed 的原形几乎总是动词），再放宽。
  // 少了这一步，using 会落到代词 us、closing 会落到残缺词条 clos 上。
  for (const pass of [0, 1]) {
    for (const [cand, rule, family] of tries) {
      if (!cand || !accept(cand)) continue;
      if (family === 'compare' && !ADJ_ONLY.has(cand)) continue;
      if (pass === 0 && (family === 'past' || family === 'ing') && !verbish(cand)) continue;
      result.base = cand;
      result.rule = rule;
      result.form = rule;
      const g = guessPOS(cand, ctx.dict);
      result.pos = g.pos; result.candidates = g.candidates;
      result.ambiguous = g.rule === 'ambiguous-dictionary';
      if (family === 'past' || family === 'ing') result.pos = 'v';
      if (family === 'plural' && result.pos === '?') result.pos = 'n';
      return result;
    }
  }

  // 未知词不猜原形：词典里没有 dissolve，就别把 dissolved 归成 dissolv。
  // 只记录它带着屈折后缀，保留原样进词表，等 wink 增强层或人工词表来收。
  let inflRule = null;
  for (const [, rule, family] of tries) {
    if (family === 'past' || family === 'ing' || family === 'compare') { inflRule = rule; break; }
  }

  for (const [suf, pool] of DERIV_SUFFIX) {
    if (core.length > suf.length + 2 && core.endsWith(suf)) {
      const stem = core.slice(0, -suf.length);
      if (pool.has(stem) || COMMON_BASES.has(stem)) {
        result.derivedFrom = stem;
        result.rule = 'derived-' + suf;
        break;
      }
    }
  }

  const g = guessPOS(core, ctx.dict);
  result.base = core;
  result.pos = g.pos;
  result.candidates = g.candidates;
  result.rule = g.rule;
  result.form = result.possessive ? 'possessive' : 'base';
  result.ambiguous = g.rule === 'ambiguous-dictionary';
  if (inflRule) {
    result.form = 'unknown-inflected';
    result.rule = 'unknown-inflected';
    result.confident = false;
    result.pos = '?';
    result.candidates = [];
    result.ambiguous = false;
  }

  if (/^[A-Z]/.test(raw) && !ctx.sentenceInitial && result.pos === '?') {
    result.pos = 'np';
    result.rule = 'proper-noun-guess';
  }

  return result;
}