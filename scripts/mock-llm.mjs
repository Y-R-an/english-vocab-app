// 本地假模型：只为端到端测试用。它说 OpenAI 的 /chat/completions 协议，
// 让 server.mjs 的 AI 管线（提示词→调用→校验→缓存→界面）可以被真实跑通，而不必消耗真 key。
// 用法：node scripts/mock-llm.mjs   （默认 127.0.0.1:5399，MOCK_PORT / MOCK_DELAY 可覆盖）
import { createServer } from 'node:http';

const PORT = Number(process.env.MOCK_PORT || 5399);
const DELAY = Number(process.env.MOCK_DELAY || 260);

const GLOSS = {
  everyone: { pos: 'pron', zh: '每个人；人人' },
  redemption: { pos: 'n', zh: '赎回；救赎' },
  relatable: { pos: 'adj', zh: '能让人共情的' },
  flawed: { pos: 'adj', zh: '有缺陷的' },
  setbacks: { pos: 'n', zh: '挫折；阻碍' },
  gilgamesh: { pos: 'n', zh: '吉尔伽美什（史诗人物）' },
  skywalker: { pos: 'n', zh: '天行者（人名）' },
  'by the end of': { pos: '', zh: '到……结束时' },
};

const SENT = 'People who generate tales of struggle and redemption from their own lives appear to have much better mental health.';
const GRAMMAR = {
  [SENT]: {
    clauses: [{
      type: '定语从句',
      text: 'who generate tales of struggle and redemption from their own lives',
      marker: 'who',
      antecedent: 'People',
      explain: '修饰主语 People，说明是哪一类人',
    }],
    points: [
      {
        cat: 'nonfinite',
        type: '不定式作表语',
        text: 'to have much better mental health',
        marker: 'to',
        explain: 'appear 是系动词，不定式短语作表语',
      },
      {
        cat: 'lexical',
        type: '比较级',
        text: 'much better',
        marker: 'much',
        explain: 'much 修饰比较级 better',
      },
    ],
    main: { subj: 'People', verb: 'appear', obj: 'to have much better mental health' },
    note: '主干是 People appear to have …，定语从句插在主语后面。',
  },
};

const TR = {
  [SENT]: '那些从自身经历中把挣扎与救赎写成故事的人，似乎拥有好得多的心理健康。',
  'However, it reminds us that there are many ways to address problems of sustainability, and that almost any ingredient can make an amazing meal.': '然而，它提醒我们，解决可持续性问题有许多方法，而且几乎任何食材都能做出一顿美味佳肴。',
  'Maybe that feeling comes from growing up in South Africa, where the phrase "There are children starving in Africa" was more than an uncomfortable fact at dinner time.': '也许那种感觉源自成长于南非，在那里，“非洲有孩子在挨饿”这句话，与其说是晚餐时的一句祷告，不如说是对事实的令人不安的提醒。',
};

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type',
};
const json = (res, code, obj) => {
  res.writeHead(code, { 'content-type': 'application/json', ...CORS });
  res.end(JSON.stringify(obj));
};

createServer(async (req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); res.end(); return; }
  if (!String(req.url).endsWith('/chat/completions')) return json(res, 404, { error: 'not found' });
  let body = '';
  for await (const c of req) body += c;
  let payload = {};
  try {
    const j = JSON.parse(body || '{}');
    const user = (j.messages || []).find((m) => m.role === 'user');
    const content = String(user && user.content || '');
    try {
      payload = JSON.parse(content);
    } catch {
      // 语文 chat 的 user 是「说明文字 + JSON 数据区」，从第一个 { 到最后一个 } 取出。
      const a = content.indexOf('{');
      const b = content.lastIndexOf('}');
      if (a < 0 || b <= a) throw new Error('no json');
      payload = JSON.parse(content.slice(a, b + 1));
    }
  } catch {
    return json(res, 400, { error: 'bad body' });
  }
  let out;
  if (Array.isArray(payload.items)) {
    out = {
      items: payload.items.map((it) => {
        const g = GLOSS[it.w];
        return g ? { w: it.w, pos: g.pos, zh: g.zh } : { w: it.w, pos: '', zh: '' };
      }),
    };
  } else if (Array.isArray(payload.sentences)) {
    out = {
      items: payload.sentences.map((x, i) => {
        const s = String(x && x.s ? x.s : x || '');
        return { i: Number.isInteger(x && x.i) ? x.i : i, zh: TR[s] || ('（模拟译文）' + s.slice(0, 24)) };
      }),
    };
  } else if (Array.isArray(payload.blanks)) {
    // 译文对齐：给完整译文，再指认每个空对应的那段字（这里是模拟：按位置挑字）
    const chars = Array.from(String(TR[payload.sentence] || '（模拟译文）'));
    const n = payload.blanks.length;
    const spans = [];
    const used = new Set();
    for (let k = 0; k < n && chars.length; k++) {
      let pos = Math.min(chars.length - 1, Math.round(((k + 0.5) * chars.length) / n));
      while (pos < chars.length && (used.has(pos) || /[，。、“”（）\s]/.test(chars[pos]))) pos++;
      if (pos >= chars.length) {
        pos = 0;
        while (pos < chars.length && used.has(pos)) pos++;
      }
      if (pos >= chars.length) break;
      used.add(pos);
      spans.push({ i: payload.blanks[k].i, text: chars[pos] });
    }
    out = { zh: chars.join(''), spans };
  } else if (payload.quote && ['word', 'phrase', 'sentence'].includes(payload.kind)) {
    // 日语 AI：返回与 src/japanese/ai.js 约定一致的信封，读音用假名，罗马音留空由前端补。
    const q = String(payload.quote || '').trim().slice(0, 120);
    out = {
      title: '模拟·' + (q.slice(0, 8) || '日语'),
      reading: '',
      romaji: '',
      pos: payload.kind === 'word' ? '名词' : '',
      gloss: '模拟释义：' + (q.slice(0, 24) || '选中的日语') + '。',
      meaning: '这是模拟的语境义，用来验证 AI 结果能落到右栏。',
      usage: '模拟语感：正式场合也能用。',
      translation: payload.kind === 'sentence' ? '这是模拟的参考译文。' : '',
      forms: [],
      synonyms: [],
      antonyms: [],
      notes: [{ label: '模拟', text: '离线假模型返回。' }],
      examples: [{ jp: q.slice(0, 30), reading: '', romaji: '', zh: '模拟例句' }],
      structure: [],
      points: [],
      tokens: (Array.isArray(payload.tokens) ? payload.tokens : []).map((t) => ({
        surface: t.surface,
        reading: t.reading,
        romaji: t.romaji,
        pos: t.pos,
        gloss: t.gloss || '模拟词义',
        note: '',
      })),
    };
  } else if (payload.kind && ['character','lexical','sentence','classical','appreciation'].includes(payload.kind)) {
    // 语文工作台：按统一信封返回，evidence.quote 必须逐字等于选中文本。
    const q = String(payload.selected || '').trim().slice(0, 80);
    const kindLabel = { character: '字', lexical: '词', sentence: '句', classical: '文言', appreciation: '鉴赏' }[payload.kind] || '分析';
    out = {
      kind: payload.kind,
      title: '模拟 · ' + (q.slice(0, 12) || kindLabel),
      reading: payload.kind === 'character' && q === '谪' ? 'zhé' : '',
      gloss: '模拟释义：' + (q || '选中的内容') + '在本句中的意思。',
      tags: ['模拟', kindLabel, '离线测试'],
      notes: [{ label: '类型', text: '按' + kindLabel + '分析。' }],
      sections: [{ heading: '语境', text: '前文：' + String(payload.before || '').slice(-24) + '；后文：' + String(payload.after || '').slice(0, 24) }],
      examples: q ? [{ text: q, note: '模拟例句，来自选中文本。' }] : [],
      evidence: q ? [{ quote: q, note: '原文选中部分。' }] : [],
    };
  } else if (typeof payload.text === 'string' && payload.text.trim()) {
    // 文档纠错：只改几个常见错字，保留原文其余部分
    const src = String(payload.text);
    const changes = [];
    let text = src;
    for (const [from, to] of [['teh', 'the'], ['recieve', 'receive'], ['enviornment', 'environment'], ['  ', ' ']]) {
      if (text.includes(from)) { text = text.split(from).join(to); changes.push({ from, to, why: '模拟纠错' }); }
    }
    out = { text, changes };
  } else if (payload.words) {
    // 中间夹成分的短语：探针拖选一段 ≥5 词就认，整句开头的不认（真实模型也不会认）
    const n = Number(payload.words);
    const ok = n >= 5 && !/^(People|We|But|Recent|Everyone)\b/.test(String(payload.text || ''));
    out = ok ? { ok: true, head: 2, tail: 2, zh: '（模拟）前后搭配' } : { ok: false };
  } else if (payload.sentence) {
    out = GRAMMAR[payload.sentence] || { clauses: [], points: [], main: {}, note: '' };
  } else {
    out = {};
  }
  await new Promise((r) => setTimeout(r, DELAY));
  json(res, 200, { choices: [{ message: { role: 'assistant', content: JSON.stringify(out) } }] });
}).listen(PORT, '127.0.0.1', () => console.log('mock llm on ' + PORT));
