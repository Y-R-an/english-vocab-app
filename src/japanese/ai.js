// 日语 AI：提示词、返回校验、日语特有的注音与罗马音归一化。
// 不依赖 DOM；浏览器通过 chatCompletion 调用，Node 测试可以直接注入 provider。
import { parseJsonLoose, clean, normalizeTitle, normalizeCorrection } from '../ai.js';
import { toRomaji } from './romaji.js';

export const JP_PROMPT_VERSION = 'jp-v1';

export class JpAiError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'JpAiError';
    this.code = code;
  }
}

const TASKS = Object.freeze({
  word: { maxTokens: 1500, label: '单词' },
  phrase: { maxTokens: 1700, label: '短语' },
  sentence: { maxTokens: 2600, label: '句子' },
});

function txt(v, max) {
  return clean(v).slice(0, max);
}

function arr(v) {
  return Array.isArray(v) ? v : [];
}

export function taskMeta(kind) {
  return TASKS[kind] || TASKS.word;
}

export function messagesFor(kind, input) {
  const meta = taskMeta(kind);
  const tokens = arr(input.tokens).slice(0, 80).map((t) => ({
    surface: txt(t.surface, 24),
    reading: txt(t.reading, 32),
    romaji: txt(t.romaji, 48),
    pos: txt(t.pos, 24),
    gloss: txt(t.gloss, 48),
  }));
  const system = [
    '你是高中日语教研员，给中国学生讲日语课文、例句和词汇。',
    '只解释日语，不要扯到英语，也不要把日语读音写成英语音标。',
    '平假名注音必须是纯假名（片假名转平假名），罗马音用 Hepburn 式。',
    '所有引用原文的字段（points.text、structure.jp）必须逐字来自 quote，不能改写、不能补字。',
    '只输出一个 JSON 对象，不要 Markdown、不要代码围栏、不要解释文字。',
    '',
    '字段约定：',
    'reading / romaji：quote 整体的平假名读音和罗马音；单词就是这个词的读音。',
    'pos：词性（名词、动词、形容词、形容动词、副词、助词、助动词、接续词等）。',
    'gloss：最常用的中文释义，1–2 个义项，用「；」分隔，不超过 40 字。',
    'meaning：这个片段在 context 里的具体意思，1–2 句，不超过 80 字。',
    'usage：语感、搭配、活用或考试注意点，不超过 100 字，没有就空字符串。',
    'forms：活用形数组，每项 {label, form, reading, romaji}；没有就空数组。',
    'synonyms / antonyms：近义词、反义词数组；没有就空数组。',
    'notes：补充说明数组，每项 {label, text}，最多 5 条。',
    'examples：例句数组，每项 {jp, reading, romaji, zh}；jp 不超过 80 字，reading 必须是纯假名。',
    'translation：整句或整段的中文参考译文；单词、短语可以空字符串。',
    'structure：句子成分数组，每项 {part, jp, reading, romaji, note}；part 如「主语」「谓语」「宾语」「状语」「修饰语」。',
    'points：语法/表达考点数组，每项 {type, text, explain}；type 不超过 12 字，text 必须逐字来自 quote，explain 不超过 40 字。',
    'tokens：按输入 tokens 的顺序逐个返回 {surface, reading, romaji, pos, gloss, note}；surface 必须与输入一致，不能增删。',
    'title：给这条材料起一个 6–16 字的中文标题；单词可空字符串。',
    '',
    '要求：读音和罗马音要准确；拿不准的读音不要编，reading 可以留空，但 romaji 必须与 reading 对应。',
    '例句要自然、适合高中生；不要出现中文式日语。',
    '只标真正有讲解价值的考点，宁少勿滥；points 最多 6 条。',
  ].join('\n');

  return [
    { role: 'system', content: system },
    {
      role: 'user',
      content: JSON.stringify({
        kind,
        label: meta.label,
        quote: txt(input.quote, 800),
        context: txt(input.context, 700),
        tokens,
      }),
    },
  ];
}

function normalizeForms(raw) {
  const out = [];
  for (const item of arr(raw)) {
    const form = txt(item && item.form, 40);
    if (!form) continue;
    const reading = txt(item && item.reading, 48);
    out.push({
      label: txt(item && item.label, 20),
      form,
      reading,
      romaji: txt(item && item.romaji, 64) || (reading ? toRomaji(reading) : ''),
    });
    if (out.length >= 12) break;
  }
  return out;
}

function normalizeExamples(raw) {
  const out = [];
  for (const item of arr(raw)) {
    const jp = txt(item && item.jp, 100);
    if (!jp) continue;
    const reading = txt(item && item.reading, 140);
    out.push({
      jp,
      reading,
      romaji: txt(item && item.romaji, 180) || (reading ? toRomaji(reading) : ''),
      zh: txt(item && item.zh, 120),
    });
    if (out.length >= 5) break;
  }
  return out;
}

function normalizeNotes(raw) {
  const out = [];
  for (const item of arr(raw)) {
    const text = txt(item && item.text, 160);
    if (!text) continue;
    out.push({ label: txt(item && item.label, 20) || '说明', text });
    if (out.length >= 6) break;
  }
  return out;
}

function normalizeStructure(raw, quote) {
  const out = [];
  for (const item of arr(raw)) {
    const jp = txt(item && item.jp, 120);
    if (!jp) continue;
    const exact = quote.includes(jp);
    const reading = txt(item && item.reading, 160);
    out.push({
      part: txt(item && item.part, 20) || '成分',
      jp,
      reading,
      romaji: txt(item && item.romaji, 200) || (reading ? toRomaji(reading) : ''),
      note: txt(item && item.note, 80),
      exact,
    });
    if (out.length >= 10) break;
  }
  return out;
}

function normalizePoints(raw, quote) {
  const out = [];
  for (const item of arr(raw)) {
    const text = txt(item && item.text, 160);
    if (!text || !quote.includes(text)) continue;
    out.push({
      type: txt(item && item.type, 20) || '表达',
      text,
      explain: txt(item && item.explain, 120),
    });
    if (out.length >= 6) break;
  }
  return out;
}

// AI 的逐词结果必须跟本地分词对齐：顺序、surface 都不许改；读音/罗马音优先本地，
// AI 只补词义和备注。这样即使模型漏词，正文注音也不会被带偏。
function normalizeTokens(raw, inputTokens) {
  const source = arr(inputTokens);
  const got = arr(raw);
  const out = [];
  for (let i = 0; i < source.length; i++) {
    const token = source[i] || {};
    const ai = got[i] && typeof got[i] === 'object' ? got[i] : {};
    const surface = txt(token.surface, 24) || txt(ai.surface, 24);
    if (!surface) continue;
    const reading = txt(token.reading, 48) || txt(ai.reading, 48);
    out.push({
      surface,
      reading,
      romaji: txt(token.romaji, 64) || txt(ai.romaji, 64) || (reading ? toRomaji(reading) : ''),
      pos: txt(token.pos, 24) || txt(ai.pos, 24),
      gloss: txt(ai.gloss, 60),
      note: txt(ai.note, 80),
    });
  }
  return out;
}

export function normalizeJpAnalysis(raw, input) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new JpAiError('invalid_output', '模型没有返回可解析的 JSON');
  }
  const kind = input.kind === 'sentence' || input.kind === 'phrase' ? input.kind : 'word';
  const quote = txt(input.quote, 800);
  const titleText = txt(raw.title, 40);
  const reading = txt(raw.reading, 160);
  const out = {
    kind,
    quote,
    title: titleText || (kind === 'word' ? quote : ''),
    reading,
    romaji: txt(raw.romaji, 220) || (reading ? toRomaji(reading) : ''),
    pos: txt(raw.pos, 30),
    gloss: txt(raw.gloss, 80),
    meaning: txt(raw.meaning, 180),
    usage: txt(raw.usage, 240),
    translation: txt(raw.translation, 400),
    forms: normalizeForms(raw.forms),
    synonyms: arr(raw.synonyms).map((x) => txt(x, 30)).filter(Boolean).slice(0, 8),
    antonyms: arr(raw.antonyms).map((x) => txt(x, 30)).filter(Boolean).slice(0, 8),
    notes: normalizeNotes(raw.notes),
    examples: normalizeExamples(raw.examples),
    structure: normalizeStructure(raw.structure, quote),
    points: normalizePoints(raw.points, quote),
    tokens: normalizeTokens(raw.tokens, input.tokens),
    warnings: [],
  };
  if (!out.gloss && !out.meaning && !out.translation) {
    throw new JpAiError('empty_output', '模型没有给出释义或译文');
  }
  if (out.structure.some((x) => !x.exact)) out.warnings.push('有句子成分未能逐字定位，已标为参考。');
  if (!out.tokens.length) out.warnings.push('逐词注音没有返回，正文注音仍按本地分词显示。');
  return out;
}

function taskName(kind) {
  return 'jp-' + (kind === 'sentence' ? 'sentence' : kind === 'phrase' ? 'phrase' : 'word');
}

function contentOf(res) {
  if (!res || typeof res !== 'object') return null;
  if (res.ok === false) {
    throw new JpAiError('upstream', txt(res.error || res.message, 200) || '模型服务没有返回结果');
  }
  const c = res.content;
  if (typeof c === 'string') return parseJsonLoose(c);
  return c && typeof c === 'object' ? c : null;
}

export async function analyze(input, ctx) {
  if (!ctx || !ctx.provider || typeof ctx.provider.chat !== 'function') {
    throw new JpAiError('no_provider', '还没有配置 AI 服务');
  }
  const kind = input.kind === 'sentence' || input.kind === 'phrase' ? input.kind : 'word';
  const meta = taskMeta(kind);
  let res;
  try {
    res = await ctx.provider.chat(messagesFor(kind, input), {
      maxTokens: meta.maxTokens,
      task: taskName(kind),
      promptVersion: JP_PROMPT_VERSION,
    });
  } catch (err) {
    if (err && err.code) throw err;
    throw new JpAiError('upstream', String((err && err.message) || err || '模型服务没有返回结果'));
  }
  const parsed = contentOf(res);
  if (!parsed) throw new JpAiError('invalid_output', '模型没有按约定返回 JSON');
  const data = normalizeJpAnalysis(parsed, { ...input, kind });
  return {
    data,
    usage: res && res.usage ? res.usage : null,
    promptVersion: JP_PROMPT_VERSION,
    model: (res && res.model) || '',
  };
}

export function correctMessages(text) {
  return [
    {
      role: 'system',
      content: [
        '你是高中日语教研员，负责校对 OCR 或手工输入的日语文本。',
        '只改明显的错误：假名错字、送假名、助词、明显的漏字/多字、全角半角混用；不要改写、润色、缩写或扩写。',
        '保留原文换行和段落；没有需要改的地方就原样返回。',
        '只输出 JSON：{"text":"校对后的完整文本","changes":[{"from":"原文片段","to":"改后片段","why":"不超过 20 字的理由"}]}。',
        'changes 最多 20 条；from/to 必须是文本里的连续片段。',
      ].join('\n'),
    },
    { role: 'user', content: JSON.stringify({ text: String(text || '').slice(0, 6000) }) },
  ];
}

export async function correct(text, ctx) {
  if (!ctx || !ctx.provider || typeof ctx.provider.chat !== 'function') {
    throw new JpAiError('no_provider', '还没有配置 AI 服务');
  }
  const src = String(text || '').replace(/\r\n?/g, '\n').trim();
  if (!src) throw new JpAiError('empty_text', '没有要纠错的文本');
  let res;
  try {
    res = await ctx.provider.chat(correctMessages(src), {
      maxTokens: 2200,
      task: 'jp-correct',
      promptVersion: JP_PROMPT_VERSION,
    });
  } catch (err) {
    if (err && err.code) throw err;
    throw new JpAiError('upstream', String((err && err.message) || err || '模型服务没有返回结果'));
  }
  const parsed = contentOf(res);
  if (!parsed) throw new JpAiError('invalid_output', '模型没有返回可用的纠错结果');
  const data = normalizeCorrection(parsed, src);
  if (!data) throw new JpAiError('invalid_output', '纠错结果为空或改动过大');
  return { data, usage: res && res.usage ? res.usage : null };
}

export function titleMessages(text) {
  return [
    {
      role: 'system',
      content: [
        '你是高中日语教研员，为学生的日语精读或背诵清单起一个中文目录标题。',
        '要求：6–16 个汉字；概括文章主题或场景；不写「日语学习」「精读」「清单」这类体裁词；',
        '不用书名号、引号、句号、冒号；不要解释。只输出 JSON：{"title":"..."}。',
      ].join('\n'),
    },
    { role: 'user', content: JSON.stringify({ text: String(text || '').slice(0, 1600) }) },
  ];
}

export async function title(text, ctx) {
  if (!ctx || !ctx.provider || typeof ctx.provider.chat !== 'function') {
    throw new JpAiError('no_provider', '还没有配置 AI 服务');
  }
  const src = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 1600);
  if (!src) throw new JpAiError('empty_text', '没有文本');
  let res;
  try {
    res = await ctx.provider.chat(titleMessages(src), {
      maxTokens: 120,
      task: 'jp-title',
      promptVersion: JP_PROMPT_VERSION,
    });
  } catch (err) {
    if (err && err.code) throw err;
    throw new JpAiError('upstream', String((err && err.message) || err || '模型服务没有返回结果'));
  }
  const parsed = contentOf(res);
  const t = normalizeTitle(parsed);
  if (!t) throw new JpAiError('invalid_output', '模型没有给出标题');
  return { title: t, usage: res && res.usage ? res.usage : null };
}
