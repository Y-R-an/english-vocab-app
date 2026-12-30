// 词典层：把 ECDICT 生成的三份数据包成一个可查询对象。
// gk.json    高考词条（带释义、音标、词频、词形变化）
// words.json 所有带考试标签的单词（中考/高考/四六级/考研/专四/专八/托福/雅思/GRE），
//            带词性、全部考试标签、频次与释义首行
// lemma.json 词形 -> 原形（18 万条）
// 不依赖 fs —— 数据由调用方读进来（Node 用 readFile，浏览器用 fetch）。

// 旧的 zipf 四档分界：zipf 越大越常见。5.1 / 4.7 / 4.1 取 gk 词表分布的切点，
// Level 0 599、Level 1 693、Level 2 1175、Level 3 1210，互不重叠；再加 Level 4＝不在 gk 词表里。
// 现在选词台默认档位走 exam-freq.json 的真题词频四等分，这里只作为词频表没加载时的兜底。
// 没有 zipf 数据时退回 ECDICT 排名（越小越常见）。
export const BAND_ZIPF = { base: 5.1, low: 4.7, mid: 4.1 };
export const BAND_FRQ = { base: 1200, low: 2500, mid: 6000 };
// 纸面上的词频符号：0–3 是真题词频四等分，* 是 208 篇里没出现
export const BAND_MARK = { base: '0', low: '1', mid: '2', high: '3', out: '*' };
// 档位名用 Level 0–4：0–3 是出现过的词按词频排名四等分，4 是从未出现
export const BAND_LABEL = { base: 'Level 0', low: 'Level 1', mid: 'Level 2', high: 'Level 3', out: 'Level 4' };
// 每档一句话说明，界面上的 tooltip 与提示都用它
export const BAND_DESC = {
  base: '真题词频排名前 25%',
  low: '真题词频排名 25%–50%',
  mid: '真题词频排名 50%–75%',
  high: '真题词频排名后 25%',
  out: '208 篇真题里没出现（含词库没收录的）',
};
export const BANDS = ['base', 'low', 'mid', 'high', 'out'];

// 考试标签：顺序就是界面下拉与词条标签的顺序，从低学段到高学段。
// 专四、专八 ECDICT 没有，来自 BSD-3-Clause 的专四/专八词表（见 THIRD_PARTY_NOTICES.md）。
export const EXAMS = [
  { code: 'zk', label: '中考', short: '中', desc: '初中毕业与高中招生' },
  { code: 'gk', label: '高考', short: '高', desc: '普通高等学校招生全国统一考试' },
  { code: 'cet4', label: '四级', short: '四', desc: '大学英语四级' },
  { code: 'cet6', label: '六级', short: '六', desc: '大学英语六级' },
  { code: 'ky', label: '考研', short: '研', desc: '全国硕士研究生招生考试英语' },
  { code: 'tem4', label: '专四', short: '专四', desc: '英语专业四级' },
  { code: 'tem8', label: '专八', short: '专八', desc: '英语专业八级' },
  { code: 'toefl', label: '托福', short: '托', desc: 'TOEFL' },
  { code: 'ielts', label: '雅思', short: '雅', desc: 'IELTS' },
  { code: 'gre', label: 'GRE', short: 'G', desc: 'GRE General Test' },
];
export const EXAM_CODES = EXAMS.map((e) => e.code);
export const examByCode = (code) => EXAMS.find((e) => e.code === code) || null;
export const examLabel = (code) => (examByCode(code) || {}).label || code;

export function createDict({ gk = [], lemma = {}, words = {}, zipf = {} } = {}) {
  const byWord = new Map();
  for (const e of gk) byWord.set(String(e.w).toLowerCase(), e);
  // JSON 表已按词索引，避免每次切页复制几十万对键值。
  function lookup(table) {
    if(table instanceof Map)return table;
    const data=table||{};
    let size;
    return {
      has:key=>Object.hasOwn(data,key),
      get:key=>Object.hasOwn(data,key)?data[key]:undefined,
      get size(){return size??=Object.keys(data).length}
    };
  }
  const lemmaMap=lookup(lemma);
  const posMap=lookup(words);
  // wordfreq 的 zipf 分数（越大越常见，7 为 the，3 以下很生僻）。数据来自多语料融合，比 ECDICT 的单一排名更稳。
  const zipfMap=lookup(zipf);

  const norm = (w) => String(w).toLowerCase();
  // 释义行开头的词性缩写 -> 词性，用于挑选与词性匹配的那一行释义
  const HEAD_POS = [
    [/^(?:vt|vi|v|aux)\./, 'v'],
    [/^n\./, 'n'],
    [/^(?:a|adj|s)\./, 'adj'],
    [/^(?:ad|adv|r)\./, 'adv'],
    [/^prep\./, 'prep'],
    [/^conj\./, 'conj'],
    [/^pron\./, 'pron'],
    [/^num\./, 'num'],
  ];
  const linePos = (line) => {
    const head = line.trim().slice(0, 11).toLowerCase();
    for (const [re, pos] of HEAD_POS) if (re.test(head)) return pos;
    return null;
  };
  const TAG_LABEL = Object.fromEntries(EXAMS.map((e) => [e.code, e.short]));
  const EXAM_INDEX = new Map(EXAM_CODES.map((c, i) => [c, i]));

  // 纸面上词性一律用英文简写（用户定的口径），内部词性 key 与 ECDICT 行首缩写都往这上面归
  const POS_ABBR = {
    n: 'n.', v: 'v.', adj: 'adj.', adv: 'adv.', pron: 'pron.', det: 'det.',
    prep: 'prep.', conj: 'conj.', num: 'num.', aux: 'aux.', modal: 'modal.',
    rel: 'rel.', interj: 'interj.', '?': '',
  };
  const posAbbr = (p) => POS_ABBR[p] || '';
  const abbrPos = (abbr) => {
    const a = String(abbr || '').toLowerCase();
    if (/^(?:vt|vi|v)$/.test(a)) return 'v';
    if (/^(?:n|pl|npl|sing)$/.test(a)) return 'n';
    if (/^(?:a|adj)$/.test(a)) return 'adj';
    if (/^(?:ad|adv)$/.test(a)) return 'adv';
    if (a === 'prep') return 'prep';
    if (a === 'conj') return 'conj';
    if (a === 'pron') return 'pron';
    if (a === 'num') return 'num';
    if (a === 'aux') return 'aux';
    if (a === 'art') return 'det';
    if (a === 'int' || a === 'interj') return 'interj';
    return '';
  };
  // 释义行拆义项：ECDICT 一行一个词性，义项之间用逗号/分号/顿号隔开
  const splitItems = (s) => String(s || '')
    .split(/[,，;；、]/)
    .map((x) => x.replace(/[。.；;，,]$/, '').trim())
    .filter((x) => x && !/^[[【]/.test(x) && x.length <= 30);
  const parseSenses = (tr) => {
    if (!tr) return [];
    return String(tr)
      .split(/\\n|\n|<br\s*\/?>/i)
      .map((s) => s.replace(/\\[rnt]/g, ' ').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .map((line) => {
        const m = line.match(/^([a-z]{1,7})\.\s*(.+)$/i);
        const abbr = m ? m[1].toLowerCase() + '.' : '';
        const body = m ? m[2] : line;
        return { abbr, pos: abbrPos(m ? m[1] : ''), items: splitItems(body) };
      })
      .filter((l) => l.items.length);
  };

  return {
    wordCount: byWord.size,
    get lemmaCount(){return lemmaMap.size},
    get taggedCount(){return posMap.size},
    /** 查高考词条：{ w, ph, tr, tag, bnc, frq, ex } 或 null */
    lookup(word) {
      return byWord.get(norm(word)) || null;
    },
    /** 查原形：只在"确实变了形"时返回值，本身即原形则返回 null */
    lemmaOf(word) {
      const w = norm(word);
      const base = lemmaMap.get(w);
      return base && base !== w ? base : null;
    },
    /** 是不是一个真词：高考词条或带标签词表里有它（形变表的键里有不少残缺词，不能拿来做收词标准） */
    isWord(word) {
      const w = norm(word);
      return byWord.has(w) || posMap.has(w);
    },
    /** 收词判断：高考词表、形变表、带标签词表，任一命中即算 */
    has(word) {
      const w = norm(word);
      return byWord.has(w) || lemmaMap.has(w) || posMap.has(w);
    },
    /** 全部考试标签（空格分隔）：zk / gk / cet4 / cet6 / ky / tem4 / tem8 / toefl / ielts / gre，没有则空串 */
    tagOf(word) {
      const e = byWord.get(norm(word)) || posMap.get(norm(word));
      return e ? e.t || e.tag || '' : '';
    },
    /** 标签数组，按 EXAMS 的顺序排好；界面上的标签与考试筛选都用它 */
    tagsOf(word) {
      const tag = this.tagOf(word);
      if (!tag) return [];
      const set = new Set(tag.split(/\s+/).filter(Boolean));
      return [...set].sort((a, b) => {
        const ia = EXAM_INDEX.has(a) ? EXAM_INDEX.get(a) : 99;
        const ib = EXAM_INDEX.has(b) ? EXAM_INDEX.get(b) : 99;
        return ia - ib || a.localeCompare(b);
      });
    },
    /** 是否带某个考试标签，例如 hasExam('abandon','cet6') */
    hasExam(word, code) {
      return this.tagsOf(word).includes(code);
    },
    /** 标签缩写：中/高/四/六/研/专四/专八/托/雅/G，最多 4 个，多了加 + */
    tagShort(word) {
      const codes = this.tagsOf(word).map((t) => TAG_LABEL[t] || '').filter(Boolean);
      return codes.length > 4 ? codes.slice(0, 4).join('') + '+' : codes.join('');
    },
    /** 词性：优先高考词条，其次带标签词表（p 字段） */
    posOf(word) {
      const w = norm(word);
      const e = byWord.get(w);
      if (e && e.p) return e.p;
      const t = posMap.get(w);
      return t ? t.p || null : null;
    },
    /** 真题频次（越低越常见，0 表示缺数据） */
    freqOf(word) {
      const e = byWord.get(norm(word)) || posMap.get(norm(word));
      return e ? Number(e.frq || e.f || 0) : 0;
    },
    /** wordfreq zipf 分数（越大越常见）；没有数据返回 0。the≈7.7，know≈6.1，tale≈4.3，permafrost≈2.8 */
    zipfOf(word) {
      return Number(zipfMap.get(norm(word)) || 0);
    },
    /**
     * 词汇分档：'base' 基础 / 'low' 初级 / 'mid' 中级 / 'high' 高级。
     * 四档互斥，合起来是整个 gk 词表；基础是最常用的一档（多半早就认识），高级是少见的一档。
     * 没收录的词按高级算，不塞进基础假装简单。
     */
    zipfBand(word) {
      const z = Number(zipfMap.get(norm(word)) || 0);
      if (z > 0) return z >= BAND_ZIPF.base ? 'base' : z >= BAND_ZIPF.low ? 'low' : z >= BAND_ZIPF.mid ? 'mid' : 'high';
      const e = byWord.get(norm(word)) || posMap.get(norm(word));
      const rank = e ? Number(e.frq || e.f || 0) : 0;
      if (rank > 0) return rank <= BAND_FRQ.base ? 'base' : rank <= BAND_FRQ.low ? 'low' : rank <= BAND_FRQ.mid ? 'mid' : 'high';
      return 'high';
    },
    /**
     * 旧 zipf 档位：不在高考词表里的算 'out'，其余走 zipfBand。
     * 现在只作为 exam-freq.json 没加载时的兜底；正常档位在选词台按真题词频四等分算。
     * 注意这是「词条层」判断，不排除功能词与专名 —— 那是选词台按 token 词性筛的。
     */
    bandOf(word) {
      return /\bgk\b/.test(this.tagOf(word)) ? this.zipfBand(word) : 'out';
    },
    /**
     * 默写默认问法：'c2e' 给中文写英文 / 'e2c' 给英文写中文。
     * 规则：初中词、或 zipf ≥ 4.6 的常见词（约相当于 gk 词表里最常见的一千多个）默认让人默写拼写；
     * 其余默认让人认义。没有 zipf 数据时退回 ECDICT 频次 ≤ 1500 的老口径。
     */
    examDir(word) {
      const e = byWord.get(norm(word)) || posMap.get(norm(word));
      if (!e) return 'e2c';
      const tag = String(e.tag || e.t || '');
      if (/\bzk\b/.test(tag)) return 'c2e';
      const z = Number(zipfMap.get(norm(word)) || 0);
      if (z > 0) return z >= 4.6 ? 'c2e' : 'e2c';
      const rank = Number(e.frq || e.f || 0);
      return rank > 0 && rank <= 1500 ? 'c2e' : 'e2c';
    },
    /** 词性英文简写：n. / v. / adj. …（纸面一律用它） */
    posAbbr,
    /**
     * 义项：默认取与词性匹配的那一行，把逗号/分号隔开的义项拆成数组。
     * items 是这一行的全部义项（编辑器里可以选更多），shown 是默认展示的前 limit 个。
     */
    // 消歧必须同时看到不同词性及同词性的多个释义行。
    senseLines(word) {
      const key = norm(word);
      const lines = parseSenses(byWord.get(key)?.tr || posMap.get(key)?.g);
      const tagged = lines.filter(line => line.pos);
      if (tagged.length) return tagged;
      // 简版词表有些释义没有行首词性，仍可用于选义。不要把专业附注并入普通义项。
      const pos = this.posOf(key) || '';
      return lines.slice(0, 1).map(line => ({ ...line, pos, abbr: line.abbr || posAbbr(pos) }));
    },
    senses(word, { pos = null, limit = 2 } = {}) {
      const e = byWord.get(norm(word));
      const t = posMap.get(norm(word));
      const raw = e && e.tr ? e.tr : (t && t.g ? t.g : '');
      const lines = parseSenses(raw);
      if (!lines.length) return { abbr: posAbbr(pos), pos: pos || '', items: [], shown: [], more: 0 };
      const matched = pos ? lines.find((l) => l.pos === pos) : null;
      const line = matched || lines.find((l) => l.pos) || lines[0];
      const items = [...new Set(line.items)];
      return {
        abbr: line.abbr || posAbbr(line.pos || pos),
        pos: line.pos || pos || '',
        items,
        shown: items.slice(0, limit),
        more: Math.max(0, items.length - limit),
      };
    },
    /** 释义摘要：优先取与词性匹配的那一行，没有就取第一行 */
    gloss(word, maxLen = 60, pos = null) {
      const e = byWord.get(norm(word));
      if (!e || !e.tr) {
        // 高考词表里没有的词，退回带标签词表的释义首行
        const t = posMap.get(norm(word));
        if (!t || !t.g) return '';
        return t.g.length > maxLen ? t.g.slice(0, maxLen) + '\u2026' : t.g;
      }
      // ECDICT 的释义里混着字面量 \\r、\\n（CSV 转义残留），一起清掉
      const clean = (s) => s.replace(/\\[rnt]/g, ' ').replace(/\s+/g, ' ').trim();
      const lines = e.tr.split(/\\n|\n|<br\s*\/?>/i).map(clean).filter(Boolean);
      if (!lines.length) return '';
      const matched = pos ? lines.find((l) => linePos(l) === pos) : null;
      const first = matched || lines[0];
      return first.length > maxLen ? first.slice(0, maxLen) + '\u2026' : first;
    },
  };
}