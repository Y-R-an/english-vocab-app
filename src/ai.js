// AI 侧：提示词构造、返回校验、把「文字片段」还原成可渲染的区间。
// 这个文件同时被 Node 服务端和浏览器引用，所以不许有 fs / process 依赖。

export const PROMPT_VERSION = 'v7';

// 高考语法白名单：只认这几类，别的一律降级成「其他」
export const CLAUSE_TYPES = {
  '定语从句': 'attr',
  '主语从句': 'subj',
  '宾语从句': 'obj',
  '表语从句': 'pred',
  '同位语从句': 'appos',
  '状语从句': 'adv',
  '名词性从句': 'noun',
  '其他': 'other',
};

export const clauseClass = (type) => CLAUSE_TYPES[type] || 'other';

// 从句之外的高考语法现象（对应高中教学里的十大块，合并了几类相近的）。
// cat 是固定大类（决定配色），type 是模型给出的具体名（「现在分词作状语」「only 倒装」）。
export const GRAMMAR_CATS = {
  nonfinite: '非谓语',
  tense: '时态',
  voice: '语态',
  agreement: '主谓一致',
  inversion: '倒装',
  emphasis: '强调',
  ellipsis: '省略',
  subjunctive: '虚拟',
  modal: '情态',
  lexical: '词法',
  pattern: '句型',
};

// 模型偶尔只给中文大类（甚至只给 type 不给 cat），这里兜回固定 key
const CAT_HINTS = [
  ['nonfinite', /非谓语|分词|不定式|动名词|独立主格|with\s*复合/],
  ['tense', /时态|完成时|进行时|将来|过去时|主将从现|时态呼应/],
  ['voice', /语态|被动/],
  ['agreement', /主谓一致|就近原则|意义一致/],
  ['inversion', /倒装/],
  ['emphasis', /强调/],
  ['ellipsis', /省略/],
  ['subjunctive', /虚拟|含蓄条件|wish|if only/i],
  ['modal', /情态|推测|used to/i],
  ['lexical', /冠词|介词|代词|名词|形容词|副词|比较级|最高级|倍数|连词|数词|构词|固定搭配|短语动词/],
  ['pattern', /句型|句式|there be|感叹句|祈使句|反意疑问|插入语|独立成分/i],
];
function catKey(raw) {
  const s = clean(raw).toLowerCase();
  if (GRAMMAR_CATS[s]) return s;
  for (const [key, re] of CAT_HINTS) if (re.test(s)) return key;
  return '';
}

// 只给短语传递完整的带标记原句，不改变普通单词的输入上限。
export function glossItems(input) {
  return (Array.isArray(input) ? input : []).map(it => {
    const phrase = it?.phrase === true;
    const w = String(it?.w || '').trim().toLowerCase();
    const ctx = String(it?.ctx || '');
    if (phrase) {
      if (!ctx.includes('【') || !ctx.includes('】') || w.length > 600 || ctx.length > 6000) return null;
      return { w, ctx, phrase: true };
    }
    return { w: w.slice(0, 40), ctx: ctx.slice(0, 240) };
  }).filter(it => it?.w).slice(0, 40);
}

export function glossMessages(items) {
  if (items.every(it => it.phrase)) return [
    { role: 'system', content: [
      '为每个英文短语提供它在所给原句中唯一最合适的简明中文释义。ctx 中【】标记所选部分，多个标记共同组成一个短语。',
      '结合完整上下文判断实际含义，区分固定搭配与比较、条件等句式。仅翻译选中的表达，省略成分用…表示，不翻译整句。',
      '不列其他义项，不加词性、例句或解释。w 必须原样返回。仅输出 JSON {"items":[{"w":"原短语","zh":"语境义"}]}。',
    ].join('') },
    { role: 'user', content: JSON.stringify({ items: items.map(({ w, ctx }) => ({ w, ctx })) }) },
  ];
  return [
    {
      role: 'system',
      content: [
        '你是高中英语教研员，为高中英语背单词、背短语清单写最简省的中文释义。',
        '要求：只给最常见、高考会考的 1–2 个义项；单词不超过 14 个汉字，短语不超过 20 个；不要例句、不要英文、不要括号注释；',
        '词性是 n / v / adj / adv / prep / conj / pron / num 之一；拿不准就留空字符串。',
        '只输出 JSON，形如 {"items":[{"w":"resilience","pos":"n","zh":"恢复力；韧性"}]}，不要任何解释文字。',
      ].join(''),
    },
    {
      role: 'user',
      content: JSON.stringify({ items: items.map((it) => ({ w: it.w, ctx: (it.ctx || '').slice(0, 240) })) }),
    },
  ];
}

export function grammarMessages(sentence) {
  return [
    {
      role: 'system',
      content: [
        '你是高中英语语法老师。给一个英文句子做高考语法标注，分两部分。',
        '',
        '一、从句 clauses：类型只允许 定语从句 / 主语从句 / 宾语从句 / 表语从句 / 同位语从句 / 状语从句。',
        '每条给：type、text（从句在句中的原文精确片段，逐字复制）、marker（引出从句的词，如 who/which/that/because/if）、',
        'antecedent（定语从句的先行词原文，其它留空）、explain（不超过 20 字，如「修饰主语 People」）。',
        '',
        '二、其它考点 points：标出从句之外、高考会考的语言现象。cat 只能取下面之一：',
        'nonfinite 非谓语 / tense 时态 / voice 语态 / agreement 主谓一致 / inversion 倒装 / emphasis 强调 /',
        'ellipsis 省略 / subjunctive 虚拟 / modal 情态 / lexical 词法 / pattern 句型。',
        '每条给：cat、type（不超过 8 字的具体考点，如「现在分词作状语」「过去完成时」「only 部分倒装」「It 强调句」「should 虚拟」「must have done 推测」「the 特指」）、',
        'text（该现象在句中的原文精确片段，逐字复制，只框住现象本身，别整句都框）、marker（触发该考点的关键词，没有就空字符串）、',
        'explain（不超过 30 字，讲清这里考什么，如「having done 先于主句动作」「过去完成时表更早的过去」）。',
        '只标真正会考的：一般现在时、普通介词短语这类没有考点的不要硬标；同一现象只标一次；points 最多 5 条，宁少勿滥。',
        '',
        '另给 main：主语 subj、谓语 verb、宾语 obj（原文片段，没有就空字符串），以及一句 note（不超过 30 字，讲句子主干）。',
        '只输出 JSON：{"clauses":[],"points":[],"main":{"subj":"","verb":"","obj":""},"note":""}。',
        '所有 text / marker / 先行词都必须是原句里的连续子串，否则那一条作废。',
      ].join(''),
    },
    { role: 'user', content: JSON.stringify({ sentence }) },
  ];
}

// 历史记录目录：给一篇文章起一个中文标题，用户靠它找回那一页
export function titleMessages(text) {
  return [
    {
      role: 'system',
      content: [
        '你是高中英语教研员，为学生的背诵/默写清单起一个中文目录标题。',
        '要求：8–16 个汉字；概括文章的主题、故事或论点，不写“词汇清单”“背诵单”“英语阅读”这类体裁词；',
        '不用书名号、引号、句号、冒号；不要英文；不要解释。',
        '只输出 JSON，形如 {"title":"好故事如何塑造心理韧性"}。',
      ].join(''),
    },
    { role: 'user', content: JSON.stringify({ text: String(text || '').slice(0, 1600) }) },
  ];
}

// 标题只留汉字/字母/数字，去掉模型爱加的引号、序号和句末标点；太短视为无效
export function normalizeTitle(obj) {
  let s = String((obj && (obj.title || obj.t)) || '')
    .replace(/^[\s\d一二三四五六七八九十]+[、.．)）]\s*/, '')
    .replace(/[\s"'“”‘’《》〈〉。.!！?？:：;；、，,]/g, '')
    .trim();
  if (s.length > 20) s = s.slice(0, 20);
  return s.length >= 4 ? s : '';
}

// 文档纠错：OCR/输入错误只改明显的字面问题，不改写、不润色
export function correctMessages(text) {
  return [
    {
      role: 'system',
      content: [
        '你是高中英语教研员，负责校对 OCR 或手工输入的英文文本。',
        '只改明显的错误：拼写、大小写、标点、同音或形近词、明显的漏字/多字。',
        '不要改写、润色、缩写、扩写，不要调整句子结构，不要换同义词；保留原文的换行和段落。',
        '没有需要改的地方就原样返回。',
        '只输出 JSON：{"text":"校对后的完整文本","changes":[{"from":"原文片段","to":"改后片段","why":"不超过 20 字的理由"}]}。',
        'changes 最多 20 条；from/to 必须是文本里的连续片段，不要解释整篇。',
      ].join(''),
    },
    { role: 'user', content: JSON.stringify({ text: String(text || '').slice(0, 6000) }) },
  ];
}

// 纠错结果要守住长度和空值；模型改写太狠或返回空，就当这次纠错失败。
export function normalizeCorrection(obj, original) {
  const orig = String(original || '').replace(/\r\n?/g, '\n').trim();
  let text = String((obj && (obj.text || obj.t)) || '').replace(/\r\n?/g, '\n').trim();
  text = text.replace(/^\s*\`\`\`[a-zA-Z]*\s*/, '').replace(/\s*\`\`\`\s*$/, '').trim();
  if (!orig || !text) return null;
  if (text.length < orig.length * 0.5 || text.length > orig.length * 2) return null;
  const raw = obj && Array.isArray(obj.changes) ? obj.changes : [];
  const changes = [];
  for (const it of raw) {
    const from = String((it && it.from) || '').slice(0, 160);
    const to = String((it && it.to) || '').slice(0, 160);
    const why = String((it && it.why) || '').slice(0, 60);
    if (!from && !to) continue;
    changes.push({ from, to, why });
    if (changes.length >= 20) break;
  }
  return { text, changes };
}

// 背句清单要能对上中文：逐句给译文，术语照原意，不许加解释
export function translateMessages(sentences) {
  return [
    {
      role: 'system',
      content: [
        '你是高中英语教研员，为英语长难句清单提供参考译文。',
        '要求：逐句译成自然、准确的现代汉语；保留专业术语的通常译法；不增删信息、不加解释、不用括号补注；每句不超过 120 个汉字。',
        '只输出 JSON，形如 {"items":[{"i":0,"zh":"译文"}]}，i 是输入句子的序号，不要任何解释文字。',
      ].join(''),
    },
    {
      role: 'user',
      content: JSON.stringify({ sentences: sentences.map((s, i) => ({ i, s: String(s).slice(0, 600) })) }),
    },
  ];
}

// 中间夹成分的短语：判断「头 1–4 个词 + 尾 1–4 个词」能不能成一个短语（take … into account）
export function phraseMessages(text, count) {
  return [
    {
      role: 'system',
      content: [
        '你是高中英语教研员。用户从文章里拖选了一段连续的英文，可能夹着别的成分。',
        '判断这段选区的开头连续 1–4 个词，加上末尾连续 1–4 个词，能不能构成一个英语固定短语、动词搭配或常用句式；',
        '按英文单词计数，忽略标点。中间允许插入形容词、宾语或状语（take … into account、make … clear、as … as）。',
        '只有确实成立、而且头尾之间至少隔开 1 个词时才返回 ok:true；否则只返回 {"ok":false}。',
        '成立时给：head（开头取几个词，1–4 的整数）、tail（末尾取几个词，1–4 的整数）、',
        'zh（该短语的中文释义，不超过 16 字，用「…」表示被隔开的部分，如「把…考虑在内」）。',
        '宁可不认，也不要硬凑。只输出 JSON：{"ok":true,"head":2,"tail":2,"zh":"…"}。',
      ].join(''),
    },
    {
      role: 'user',
      content: JSON.stringify({ text: String(text).slice(0, 300), words: count }),
    },
  ];
}

// 头尾必须各 1–4 个词、合起来不超过选区、中间至少隔 1 个词；模型乱给就整条作废
export function normalizePhrase(obj, count) {
  if (!Number.isInteger(count) || !obj || obj.ok !== true) return null;
  const head = Number(obj.head), tail = Number(obj.tail);
  if (!Number.isInteger(head) || !Number.isInteger(tail)) return null;
  if (head < 1 || head > 4 || tail < 1 || tail > 4) return null;
  if (head + tail > count) return null;
  if (count - head - tail < 1) return null;
  return { head, tail, zh: clean(obj.zh).slice(0, 40) };
}

// 默写句的译文：模型只负责「译」和「指认」——给出完整译文，再列出每个空在译文里对应的那段中文。
// 早先让模型自己在译文里插占位符，它一漏标整句就判废（实测漏标很常见），译文也被掏得读不通。
// 现在由前端按 spans 的字符区间画下划线，漏标某个空就少一条线，译文始终完整。
export function alignMessages(sentence, blanks, reference = '', occurrences = []) {
  return [
    {
      role: 'system',
      content: [
        reference ? '在给定中文译文 reference 中找到各英文空位的对应片段。直接使用原译文，不要重新翻译。' :
        '你是高中英语教研员。任务分两步：第一，把英文句子译成自然、准确的现代汉语；第二，在译文里指出每个空的英文词对应的那段中文。',
        'spans 里每项是 {"i":编号,"text":"译文里原样截取的一段中文"}。text 必须是 zh 里连着的一段字，一个字都不能改，也不能自己造。',
        '每项的 occurrence 表示英文词在原句的第几次出现，从 1 开始。若中文片段重复，必须在对应的 span 中加入 occurrence 表示该片段在译文中的第几次出现，从 1 开始。一个编号最多一次，中文不能重叠。只取最小准确片段，没有对应字就跳过。',
        '示例：句子 The book that I bought is on the desk.，空 0=that、1=on；可给出 {"zh":"我买的那本书在书桌上。","spans":[{"i":0,"text":"那本"},{"i":1,"text":"在书桌上"}]}',
        '不增删信息、不加解释；整句不超过 140 个汉字。只输出 JSON，形如 {"zh":"……","spans":[…] }，不要任何解释文字。',
      ].join(''),
    },
    {
      role: 'user',
      content: JSON.stringify({
        sentence: String(sentence).slice(0, 600),
        ...(reference ? { reference } : {}),
        blanks: blanks.map((word, i) => {
          const w = String(word).slice(0, 40);
          const occurrence = occurrences[i];
          const entry = { i, w };
          if (Number.isInteger(occurrence) && occurrence > 0) entry.occurrence = occurrence;
          return entry;
        }),
      }),
    },
  ];
}

export function normalizeAlign(obj, count, reference = '') {
  const zh = reference || clean(obj && obj.zh);
  if (!zh || zh.length > 400) return null;
  const items = obj && Array.isArray(obj.spans) ? obj.spans : [];
  const used = new Set();
  const spans = [];
  for (const it of items) {
    const i = Number(it && it.i);
    const text = clean(it && it.text);
    if (!Number.isInteger(i) || i < 0 || i >= count || used.has(i)) continue;
    if (!text || text.length > 40) continue;
    const occurrence = it.occurrence == null ? null : Number(it.occurrence);
    if (occurrence !== null && (!Number.isInteger(occurrence) || occurrence < 1)) continue;
    let start = zh.indexOf(text);
    for (let n = 1; start >= 0; n++) {
      if (occurrence === n || (occurrence === null && !spans.some(s => s.start === start && s.text === text))) break;
      start = zh.indexOf(text, start + text.length);
    }
    if (start < 0) continue;
    used.add(i);
    spans.push({ i, start, end: start + text.length, text });
  }
  if (!spans.length) return null;
  spans.sort((a, b) => a.start - b.start);
  // 同一段中文不能对应两个空：后到的、跟前一段重叠的丢掉
  const out = [];
  for (const s of spans) {
    const prev = out[out.length - 1];
    if (prev && s.start < prev.end) continue;
    out.push(s);
  }
  return { zh, spans: out };
}

export function normalizeTranslations(obj, asked) {
  const out = new Map();
  const items = obj && Array.isArray(obj.items) ? obj.items : [];
  const n = asked.length;
  for (const it of items) {
    const i = Number(it && it.i);
    if (!Number.isInteger(i) || i < 0 || i >= n) continue;
    const zh = clean(it.zh);
    if (!zh || zh.length > 240) continue;
    out.set(i, zh);
  }
  return out;
}

// 模型有时仍会包代码围栏或先说一句废话，这里只取出最外层的大括号
export function parseJsonLoose(text) {
  if (typeof text !== 'string') return null;
  const tick = String.fromCharCode(96);
  const s = text.split(tick).join('').trim();
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    return JSON.parse(s.slice(a, b + 1));
  } catch {
    return null;
  }
}

export const clean = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();

// 模型给的片段两端经常挂着句读和空白（", which they…"、"the tale, "）：底色不该画到标点上。
// 定位到原文之后再往里收一圈，只留真正的词句；收完是空的就当这条没给。
const EDGE_PUNCT = /[\s.,;:!?'"“”‘’()\[\]{}<>—–\-…、，。；：！？（）【】《》“”‘’]/;
export function trimSpan(text, start, end) {
  let s = start;
  let e = end;
  while (s < e && EDGE_PUNCT.test(text[s])) s++;
  while (e > s && EDGE_PUNCT.test(text[e - 1])) e--;
  return e > s ? { start: s, end: e } : null;
}

export function normalizeGlosses(obj, asked) {
  const out = new Map();
  const items = obj && Array.isArray(obj.items) ? obj.items : [];
  const want = new Set(asked.map((it) => it.w));
  for (const it of items) {
    const w = clean(it && it.w).toLowerCase();
    if (!w || !want.has(w)) continue;
    const zh = clean(it.zh).replace(/^(?:n|v|adj|adv|prep|conj|pron|num)\.\s*/i, '');
    if (!zh || zh.length > 40) continue;
    const pos = clean(it.pos).toLowerCase();
    out.set(w, { zh, pos: ['n', 'v', 'adj', 'adv', 'prep', 'conj', 'pron', 'num'].includes(pos) ? pos : '' });
  }
  return out;
}

// 模型给的是「片段」，不是下标：靠 indexOf 落位，对不上的从句直接丢掉，
// 宁可少标一个，也不能把颜色画到错的字上。
export function normalizeGrammar(obj, sentence) {
  const text = String(sentence || '');
  const res = { clauses: [], points: [], main: { subj: '', verb: '', obj: '' }, note: '', dropped: 0 };
  if (!obj || !text) return res;
  const clauses = Array.isArray(obj.clauses) ? obj.clauses : [];
  const spans = [];
  for (const c of clauses) {
    const frag = clean(c && c.text);
    if (!frag) { res.dropped++; continue; }
    const at = text.indexOf(frag);
    if (at < 0) { res.dropped++; continue; }
    const span = trimSpan(text, at, at + frag.length);
    if (!span) { res.dropped++; continue; }
    const { start, end } = span;
    if (spans.some((s) => start < s.end && end > s.start)) { res.dropped++; continue; }
    spans.push({ start, end });
    const marker = clean(c.marker);
    const mi = marker ? text.indexOf(marker, start) : -1;
    const ante = clean(c.antecedent);
    // 先行词必须在从句开始之前出现，否则多半是模型把从句里的词当成了先行词
    const ai = ante ? text.indexOf(ante, 0) : -1;
    const anteOk = ai >= 0 && ai < start && ai + ante.length <= start;
    res.clauses.push({
      type: CLAUSE_TYPES[c.type] ? c.type : '其他',
      cls: clauseClass(c.type),
      text: text.slice(start, end),
      start,
      end,
      marker,
      markerStart: mi >= 0 && mi < end ? mi : -1,
      markerEnd: mi >= 0 && mi < end ? mi + marker.length : -1,
      antecedent: anteOk ? ante : '',
      antecedentStart: anteOk ? ai : -1,
      antecedentEnd: anteOk ? ai + ante.length : -1,
      explain: clean(c.explain).slice(0, 40),
    });
  }
  res.clauses.sort((a, b) => a.start - b.start);

  // 其它考点：不要求互不重叠（从句里夹着非谓语很常见），同位置同类的去重
  const points = Array.isArray(obj.points) ? obj.points : [];
  for (const p of points) {
    if (res.points.length >= 5) break;
    const frag = clean(p && p.text);
    if (!frag || frag.length > 200) { res.dropped++; continue; }
    const at = text.indexOf(frag);
    if (at < 0) { res.dropped++; continue; }
    const span = trimSpan(text, at, at + frag.length);
    if (!span) { res.dropped++; continue; }
    const { start, end } = span;
    if (res.points.some((x) => x.start === start && x.end === end && x.cat === catKey(p.cat))) continue;
    const cat = catKey(p.cat) || catKey(p.type) || 'pattern';
    const type = clean(p.type).slice(0, 16) || GRAMMAR_CATS[cat];
    const marker = clean(p.marker);
    const mi = marker ? text.indexOf(marker, start) : -1;
    res.points.push({
      cat,
      cls: 'g-' + cat,
      type,
      text: text.slice(start, end),
      start,
      end,
      marker,
      markerStart: mi >= 0 && mi < end ? mi : -1,
      markerEnd: mi >= 0 && mi < end ? mi + marker.length : -1,
      explain: clean(p.explain).slice(0, 40),
    });
  }
  res.points.sort((a, b) => a.start - b.start || a.end - b.end);

  const main = obj.main || {};
  for (const k of ['subj', 'verb', 'obj']) {
    const f = clean(main[k]);
    if (f && text.indexOf(f) >= 0) res.main[k] = f;
  }
  res.note = clean(obj.note).slice(0, 60);
  return res;
}

// 把一串「区间 + 类名」摊平成不重叠的渲染段。
// 用逐字符上色的方式做，而不是整段替换：从句里套着标记词（who / that）时，
// 标记词要压住从句的底色，从句剩下的部分再各画一段，不能因为重叠就把整个从句丢掉。
// rank 越大越优先：标记词 3 > 从句 2 > 先行词 1。
export function segmentMarks(text, grammar) {
  const src = String(text || '');
  const n = src.length;
  if (!n) return [];
  const cell = new Array(n).fill(null);
  const paint = (start, end, rank, cls, key) => {
    if (start < 0 || end > n || end <= start) return;
    for (let i = start; i < end; i++) {
      const cur = cell[i];
      if (!cur || cur.rank < rank) cell[i] = { rank, cls, key };
    }
  };
  // rank：考点触发词 5 > 从句标记词 4 > 考点本体 3 > 从句本体 2 > 先行词 1。
  // 考点本体压在从句本体之上，所以「定语从句里的非谓语」能同时看见两层：粉底还在，词底下多一条考点色线。
  if (grammar) {
    for (const c of grammar.clauses || []) {
      if (c.antecedentStart >= 0) paint(c.antecedentStart, c.antecedentEnd, 1, 'ant', 'ant' + c.start);
      paint(c.start, c.end, 2, 'cl s-' + c.cls, 'cl' + c.start);
      if (c.markerStart >= 0) paint(c.markerStart, c.markerEnd, 4, 'mk s-' + c.cls, 'mk' + c.start);
    }
    for (const p of grammar.points || []) {
      paint(p.start, p.end, 3, 'pt ' + p.cls, 'pt' + p.start);
      if (p.markerStart >= 0) paint(p.markerStart, p.markerEnd, 5, 'pm ' + p.cls, 'pm' + p.start);
    }
  }
  const out = [];
  let i = 0;
  while (i < n) {
    const at = cell[i];
    let j = i + 1;
    while (j < n) {
      const b = cell[j];
      const same = at ? b && b.key === at.key : !b;
      if (!same) break;
      j++;
    }
    out.push({ text: src.slice(i, j), cls: at ? at.cls : '', key: at ? at.key : '', start: i });
    i = j;
  }
  return out;
}
