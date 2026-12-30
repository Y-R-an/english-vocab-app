import { createServer } from 'node:http';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { stat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  PROMPT_VERSION, glossItems, glossMessages, grammarMessages, translateMessages, alignMessages, phraseMessages, titleMessages, correctMessages,
  parseJsonLoose, normalizeGlosses, normalizeGrammar, normalizeTranslations, normalizeAlign, normalizePhrase, normalizeTitle, normalizeCorrection,
} from './src/ai.js';
import { hashPassword, verifyPassword, newToken, parseCookies, cookieFor, clearCookie, validEmail, validPassword, SESSION_DAYS } from './src/auth.js';
import {
  createUser, userByEmail, userById, addCredits, spendCredits, setPlan, createSession, sessionUser,
  deleteSession, saveHistory, listHistory, getHistory, updateHistoryTitle, deleteHistory, countHistory, monthUsage, creditHistory,
  createOrder, publicUser, openDb, now, upsertAdmin,
} from './src/db.js';
import { creditsFor, usageCost, PLANS, PACKS, planOf, FREE_CREDITS } from './src/credits.js';
import { normalizeProvider, providerCost, providerHost, isPrivateHost } from './src/providers.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 5173);
const HOST = process.env.HOST || '127.0.0.1';
const CACHE_DIR = path.join(ROOT, '.cache', 'ai');

function readDotEnv() {
  const p = path.join(ROOT, '.env');
  if (!existsSync(p)) return {};
  const out = {};
  for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trim().startsWith('#')) continue;
    out[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
  return out;
}

const DOTENV = readDotEnv();
const ADMIN_EMAIL = String(process.env.ADMIN_EMAIL || DOTENV.ADMIN_EMAIL || 'admin@vocab.local').trim().toLowerCase();
const ADMIN_PASSWORD = String(process.env.ADMIN_PASSWORD || DOTENV.ADMIN_PASSWORD || '');
const ADMIN_CREDITS = Math.max(0, Number(process.env.ADMIN_CREDITS || DOTENV.ADMIN_CREDITS || 100000));
const SINGLE_USER = String(process.env.SINGLE_USER || DOTENV.SINGLE_USER || '1') !== '0';
const cfg = () => {
  const base = (process.env.DEEPSEEK_BASE_URL || DOTENV.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/+$/, '');
  // 重做（用户点 👎 或自动补漏）换一个更会推理的模型；只有 DeepSeek 自家端点才默认上 reasoner，
  // 别的兼容服务商不保证有这个型号，交给 DEEPSEEK_RETRY_MODEL 显式指定，配空则退回同模型加长思考。
  const retryModel = process.env.DEEPSEEK_RETRY_MODEL || DOTENV.DEEPSEEK_RETRY_MODEL ||
    (/deepseek\.com/i.test(base) ? 'deepseek-reasoner' : '');
  return {
    key: process.env.DEEPSEEK_API_KEY || DOTENV.DEEPSEEK_API_KEY || '',
    base,
    model: process.env.DEEPSEEK_MODEL || DOTENV.DEEPSEEK_MODEL || 'deepseek-chat',
    retryModel,
  };
};

const TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.webmanifest', 'application/manifest+json; charset=utf-8'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.md', 'text/markdown; charset=utf-8'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.pdf', 'application/pdf'],
  ['.svg', 'image/svg+xml'],
]);

const DENY = [/^\/data(\/|$)/, /^\/\.env/, /^\/\.cache(\/|$)/, /^\/\.git(\/|$)/, /^\/node_modules(\/|$)/, /^\/test(\/|$)/, /^\/package-lock\.json$/];

function resolveSafe(rawUrl) {
  const pathname = decodeURIComponent(String(rawUrl).split('?')[0]);
  if (DENY.some((re) => re.test(pathname))) return null;
  // 首页是十学科入口；/subject/<id> 共用同一个工作台壳，由前端按 id 渲染。
  const rel = pathname === '/'
    ? 'index.html'
    : /^\/subject\/[^/]+\/?$/.test(pathname)
      ? 'public/subject.html'
      : pathname.replace(/^\/+/, '');
  const abs = path.resolve(ROOT, rel);
  if (abs !== ROOT && !abs.startsWith(ROOT + path.sep)) return null;
  return abs;
}

const send = (res, code, obj) => {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
};

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let buf = '';
    req.on('data', (c) => {
      buf += c;
      if (buf.length > (limit || 256 * 1024)) { reject(new Error('too-large')); req.destroy(); }
    });
    req.on('end', () => resolve(buf));
    req.on('error', reject);
  });
}

const sha = (s) => createHash('sha1').update(s).digest('hex');
const originOk = (req) => {
  const o = req.headers.origin;
  if (!o) return true;
  try { return new URL(o).host === req.headers.host; } catch { return false; }
};

const AUTH_HITS = new Map();
function rate(key, max, ms) {
  const t = Date.now();
  const arr = (AUTH_HITS.get(key) || []).filter((x) => t - x < ms);
  if (arr.length >= max) return false;
  arr.push(t);
  AUTH_HITS.set(key, arr);
  return true;
}

function clientIp(req) {
  const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xff || req.socket.remoteAddress || '';
}

function isLoopbackIp(ip) {
  const s = String(ip || '').replace(/^::ffff:/i, '');
  return s === '::1' || s === '127.0.0.1' || s.startsWith('127.');
}

async function currentUser(req) {
  const token = parseCookies(req.headers.cookie).sid;
  const u = sessionUser(token);
  if (!u) return { user: null, token: null };
  if (u.plan !== 'free' && u.plan_until && u.plan_until < now()) {
    setPlan(u.id, 'free', 0);
    return { user: userById(u.id), token };
  }
  return { user: u, token };
}

function planInfo(user) {
  // 订阅到期后自动回免费档（历史保留，只是不能再新增）
  const expired = user.plan !== 'free' && user.plan_until && user.plan_until < now();
  const p = planOf(expired ? 'free' : user.plan);
  return { id: p.id, name: p.name, history: p.history, days: p.days, priceCents: p.priceCents };
}

async function handleRegister(req, res) {
  // 公开注册已关闭：只保留启动时由 ADMIN_EMAIL / ADMIN_PASSWORD 建的管理员账号。
  req.resume(); // 不读 body，但要排空，避免 keep-alive 连接里残留请求体
  return send(res, 403, { ok: false, error: 'registration-closed' });
}

async function handleLogin(req, res) {
  const ip = clientIp(req);
  if (!rate('login:' + ip, 20, 60000)) return send(res, 429, { ok: false, error: 'too-many' });
  let body;
  try { body = JSON.parse((await readBody(req)) || '{}'); } catch { return send(res, 400, { ok: false, error: 'bad-request' }); }
  const email = String(body.email || '').trim().toLowerCase();
  if (SINGLE_USER && email !== ADMIN_EMAIL) return send(res, 403, { ok: false, error: 'not-allowed' });
  const row = userByEmail(email);
  const ok = row ? await verifyPassword(String(body.password || ''), row.pass) : false;
  if (!ok) return send(res, 401, { ok: false, error: 'bad-credential' });
  if (row.plan !== 'free' && row.plan_until && row.plan_until < now()) setPlan(row.id, 'free', 0);
  const token = createSession(row.id, SESSION_DAYS);
  res.setHeader('set-cookie', cookieFor(token, process.env.COOKIE_SECURE === '1'));
  return send(res, 200, { ok: true, user: publicUser(userById(row.id)), plan: planInfo(userById(row.id)) });
}

function mePayload(user, includeUsage = true) {
  const p = planInfo(user);
  const out = { user: publicUser(user), plan: p, history: { count: countHistory(user.id), limit: p.history } };
  if (includeUsage) out.usage30d = monthUsage(user.id);
  return out;
}

async function handleMe(req, res, user) {
  return send(res, 200, Object.assign({ ok: true }, mePayload(user)));
}

async function handleHistory(req, res, user, url) {
  const parts = url.split('?')[0].split('/').filter(Boolean); // api history [id]
  if (req.method === 'GET' && parts.length === 2) {
    return send(res, 200, { ok: true, items: listHistory(user.id, 100), limit: planInfo(user).history });
  }
  if (req.method === 'POST' && parts.length === 2) {
    let body;
    try { body = JSON.parse((await readBody(req, 1024 * 1024)) || '{}'); } catch { return send(res, 400, { ok: false, error: 'bad-request' }); }
    const payload = body.payload;
    if (!payload || typeof payload !== 'object') return send(res, 400, { ok: false, error: 'bad-payload' });
    if (JSON.stringify(payload).length > 900 * 1024) return send(res, 413, { ok: false, error: 'too-large' });
    const limit = planInfo(user).history;
    if (countHistory(user.id) >= limit) return send(res, 409, { ok: false, error: 'history-limit', limit });
    const title = String(body.title || payload.title || '未命名清单').slice(0, 120);
    const id = saveHistory(user.id, String(body.kind || 'sheet'), title, payload);
    if (body.autoTitle !== false && payload.source) {
      // 故意不 await：生成清单先跳转，标题在后台补；失败保留客户端给的临时标题
      titleHistory(user.id, id, payload.source).catch((err) => console.warn('标题补写失败：', err.message));
    }
    return send(res, 200, { ok: true, id, history: { count: countHistory(user.id), limit } });
  }
  if (parts.length === 3) {
    const id = parts[2];
    if (req.method === 'GET') {
      const row = getHistory(user.id, id);
      if (!row) return send(res, 404, { ok: false, error: 'not-found' });
      let payload = null;
      try { payload = JSON.parse(row.payload); } catch { payload = null; }
      return send(res, 200, { ok: true, item: { id: row.id, kind: row.kind, title: row.title, createdAt: row.created_at, payload } });
    }
    if (req.method === 'DELETE') {
      const done = deleteHistory(user.id, id);
      return send(res, done ? 200 : 404, { ok: done, history: { count: countHistory(user.id), limit: planInfo(user).history } });
    }
  }
  return send(res, 404, { ok: false, error: 'not-found' });
}

async function handleBilling(req, res, user, url) {
  const pathname = url.split('?')[0];
  if (req.method === 'GET' && pathname === '/api/billing/plans') {
    return send(res, 200, { ok: true, packs: PACKS, plans: Object.values(PLANS), creditYuan: Number(process.env.CREDIT_YUAN || 0.01) });
  }
  if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'method' });
  let body;
  try { body = JSON.parse((await readBody(req)) || '{}'); } catch { return send(res, 400, { ok: false, error: 'bad-request' }); }
  if (pathname === '/api/billing/recharge') {
    const pack = PACKS.find((p) => p.id === body.packId);
    if (!pack) return send(res, 400, { ok: false, error: 'bad-pack' });
    createOrder(user.id, 'pack', pack.id, pack.priceCents, pack.credits);
    const u = addCredits(user.id, pack.credits, 'recharge:' + pack.id, JSON.stringify({ priceCents: pack.priceCents }));
    return send(res, 200, { ok: true, paid: true, credits: pack.credits, balance: u.credits, note: '演示支付：未接真实支付渠道，已直接入账' });
  }
  if (pathname === '/api/billing/subscribe') {
    const plan = PLANS[String(body.planId || '')];
    if (!plan || plan.id === 'free') return send(res, 400, { ok: false, error: 'bad-plan' });
    const start = Math.max(now(), user.plan_until || 0);
    const until = start + plan.days * 86400000;
    createOrder(user.id, 'plan', plan.id, plan.priceCents, plan.credits);
    addCredits(user.id, plan.credits, 'subscribe:' + plan.id, JSON.stringify({ days: plan.days }));
    const u = setPlan(user.id, plan.id, until);
    return send(res, 200, { ok: true, paid: true, plan: planInfo(u), planUntil: until, credits: plan.credits, balance: u.credits, note: '演示订阅：未接真实支付渠道，已直接开通' });
  }
  return send(res, 404, { ok: false, error: 'not-found' });
}

let _db = null;
const dbReady = () => (_db = _db || openDb());

async function cacheGet(key) {
  try { return JSON.parse(await readFile(path.join(CACHE_DIR, key + '.json'), 'utf8')); } catch { return null; }
}
async function cachePut(key, data) {
  try {
    await mkdir(CACHE_DIR, { recursive: true });
    await writeFile(path.join(CACHE_DIR, key + '.json'), JSON.stringify({ data, at: new Date().toISOString() }));
  } catch {}
}

// 重做时追加的一条系统指令：说清上一轮哪里不够，否则模型会把同一个答案原样吐回来
const RETRY_HINT = {
  miss: '上一轮你漏掉了一些条目。这次逐条处理，每一条都必须给出结果，不许省略。',
  bad: '用户判定上一轮的结果不准确。重新判断一遍，给出更准确的结果，不要重复上一轮的说法。',
};

function withRetryHint(messages, why) {
  return messages.concat([{ role: 'system', content: RETRY_HINT[why] || RETRY_HINT.bad }]);
}

async function callModel(messages, maxTokens, provider = null, opts = null) {
  const c = cfg();
  const base = provider && provider.baseUrl ? provider.baseUrl : c.base;
  const model = provider && provider.model ? provider.model : c.model;
  const key = provider ? provider.apiKey : c.key;
  const headers = { 'content-type': 'application/json' };
  if (key) headers.authorization = 'Bearer ' + key;
  const send = async (body) => {
    const r = await fetch(base + '/chat/completions', {
      method: 'POST',
      headers,
      body: JSON.stringify(Object.assign({ temperature: 0.1, max_tokens: maxTokens || 700 }, body)),
      signal: AbortSignal.timeout(opts && opts.retry ? 120000 : 45000),
    });
    if (!r.ok) {
      const t = await r.text().catch(() => '');
      const err = new Error('upstream ' + r.status + ' ' + t.slice(0, 200));
      err.status = r.status;
      throw err;
    }
    const j = await r.json();
    const content = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    return { content: String(content || ''), usage: {...j.usage,model:j.model||body.model,requestId:j.id} };
  };
  if (!opts || !opts.retry) {
    return send({ model, messages, response_format: { type: 'json_object' } });
  }
  // 重做：先试更会推理的模型（云端才有），不行再给原模型加思考强度，最后退回普通请求——
  // 兼容服务商对这些字段的支持参差，退到能跑为止，总比直接报错强。
  // 短句结构化重做仍绕过缓存，避免推理输出占满 JSON 的生成额度。
  if (opts.sentence) {
    const [system,...rest]=messages;
    return send({model, messages:[{...system,content:system.content+'\n'+RETRY_HINT[opts.retry]},...rest],
      temperature:0.35,response_format:{type:'json_object'}});
  }
  const msgs = withRetryHint(messages, opts.retry);
  const strong = provider ? '' : c.retryModel;
  if (strong && strong !== model) {
    try {
      return await send({ model: strong, messages: msgs, temperature: 0.35, max_tokens: Math.max(maxTokens || 700, 1400) });
    } catch (err) {
      if (![400, 404, 422].includes(err.status)) throw err;
    }
  }
  try {
    return await send({ model, messages: msgs, temperature: 0.35, reasoning_effort: 'high' });
  } catch (err) {
    if (![400, 422].includes(err.status)) throw err;
    return send({ model, messages: msgs, temperature: 0.35, response_format: { type: 'json_object' } });
  }
}

function settle(user, task, usage) {
  const credits = creditsFor(usage);
  const cost = usageCost(usage);
  const u = credits > 0 ? spendCredits(user.id, credits, task, Object.assign({}, usage, cost)) : user;
  return { credits, creditedUser: u, cost };
}

// 历史记录标题是「后台补写」：先落下清单，AI 回来自动把日期标题换成文章标题。
// 不挡生成清单的跳转，也不向客户端回传；打开历史栏时通常已经换好了。
async function titleHistory(userId, id, text) {
  const { key, model } = cfg();
  if (!key) return;
  const src = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 1600);
  if (!src) return;
  const ck = sha(PROMPT_VERSION + '|title|' + model + '|' + src);
  let title = '';
  const hit = await cacheGet(ck);
  if (hit && hit.data) title = String(hit.data);
  if (!title) {
    const r = await callModel(titleMessages(src), 120);
    title = normalizeTitle(parseJsonLoose(r.content));
    if (!title) return;
    await cachePut(ck, title);
  }
  updateHistoryTitle(userId, id, title);
}

async function handleAi(req, res, user) {
  let body;
  try { body = JSON.parse((await readBody(req)) || '{}'); } catch { return send(res, 400, { ok: false, error: 'bad-request' }); }

  const provider = normalizeProvider(body.provider);
  const byok = Boolean(provider && provider.kind === 'openai-compatible');
  // 重做：用户点 👎 或客户端发现漏项时带上来。不吃旧缓存，换更强的模型再问。
  const retry = body.retry === 'miss' || body.retry === 'bad' ? body.retry : '';
  const ip = clientIp(req);
  const limitKey = user ? 'ai:u:' + user.id : 'ai:ip:' + ip;
  if (!rate(limitKey, byok ? 60 : 30, 60000)) return send(res, 429, { ok: false, error: 'too-many' });

  if (!byok) {
    if (!user) return send(res, 401, { ok: false, error: 'login-required' });
    const { key } = cfg();
    if (!key) return send(res, 503, { ok: false, error: 'no-key' });
    dbReady();
  } else {
    const host = providerHost(provider);
    // 公网部署时，不能让任何登录用户借服务端访问 127.0.0.1/内网（SSRF）。
    // 本机请求（桌面端/本地开发）仍可连 Ollama 或局域网模型。
    if (isPrivateHost(host) && !isLoopbackIp(ip)) {
      return send(res, 400, { ok: false, error: 'private-provider', message: '服务器不能代你访问本机或内网地址；请在本地运行，或改用公网地址' });
    }
    // 本机 Ollama 允许无 Key；其它地址没 Key 直接说清楚，免得 401 被当成网络错误。
    if (!provider.apiKey && !isPrivateHost(host)) {
      return send(res, 400, { ok: false, error: 'missing-key', message: '这个服务商需要 API Key' });
    }
  }

  const fresh = !byok && user ? userById(user.id) : null;
  if (!byok && fresh.credits <= 0) return send(res, 402, { ok: false, error: 'no-credits', credits: 0 });

  // BYOK 的请求不落共享磁盘缓存：Key 和内容都留在本机，云端也不该拿到别人的缓存。
  const cacheRead = byok || retry ? async () => null : cacheGet;
  const cacheWrite = byok || retry ? async () => {} : cachePut;
  const model = byok ? provider.model : cfg().model;
  const retryOpt = retry ? { retry, sentence: body.task==='grammar'||body.task==='translate' } : null;

  const withMode = (obj) => Object.assign({ model, mode: byok ? 'byok' : 'cloud' }, obj);
  const cached = (payload) => send(res, 200, withMode(Object.assign(
    { ok: true, cached: true },
    byok ? {} : { charged: 0, balance: fresh ? fresh.credits : null },
    payload
  )));
  const ok = (payload, usage) => {
    if (byok) return send(res, 200, withMode(Object.assign({ ok: true, cached: false }, payload, { usage: providerCost(usage || {}, provider) })));
    const s = settle(fresh, body.task, usage || {});
    const baseUrl=cfg().base;
    const estimate=providerHost({baseUrl})==='api.deepseek.com'
      ? providerCost(usage||{},{model,baseUrl})
      : {...s.cost,model:usage?.model||model,requestId:usage?.requestId,cacheHit:usage?.prompt_cache_hit_tokens,cacheMiss:usage?.prompt_cache_miss_tokens};
    return send(res, 200, withMode(Object.assign({ ok: true, cached: false }, payload, { charged: s.credits, balance: s.creditedUser.credits, usage: estimate })));
  };

  try {
    if (body.task === 'chat') {
      const messages = (Array.isArray(body.messages) ? body.messages : []).slice(0, 20)
        .map((m) => ({
          role: m && m.role === 'assistant' ? 'assistant' : m && m.role === 'system' ? 'system' : 'user',
          content: String(m && m.content || '').trim().slice(0, 12000),
        }))
        .filter((m) => m.content);
      const total = messages.reduce((n, m) => n + m.content.length, 0);
      if (!messages.length || total > 28000) return send(res, 400, { ok: false, error: 'bad-request' });
      const maxTokens = Math.max(100, Math.min(4000, Number(body.maxTokens) || 1200));
      const r = await callModel(messages, maxTokens, byok ? provider : null, retryOpt);
      return ok({ content: r.content }, r.usage);
    }
    if (body.task === 'title') {
      const text = String(body.text || '').replace(/\s+/g, ' ').trim().slice(0, 1600);
      if (!text) return send(res, 400, { ok: false, error: 'bad-request' });
      const ck = sha(PROMPT_VERSION + '|title|' + model + '|' + text);
      const hit = await cacheRead(ck);
      if (hit && hit.data) return cached({ title: hit.data });
      const r = await callModel(titleMessages(text), 120, byok ? provider : null, retryOpt);
      const parsed = parseJsonLoose(r.content);
      const title = normalizeTitle(parsed);
      if (!title) return send(res, 502, { ok: false, error: 'bad-json', raw: r.content.slice(0, 300) });
      await cacheWrite(ck, title);
      return ok({ title }, r.usage);
    }
    if (body.task === 'correct') {
      const text = String(body.text || '').replace(/\r\n?/g, '\n').trim().slice(0, 6000);
      if (!text) return send(res, 400, { ok: false, error: 'bad-request' });
      const ck = sha(PROMPT_VERSION + '|correct|' + model + '|' + text);
      const hit = await cacheRead(ck);
      if (hit && hit.data) return cached({ data: hit.data });
      const r = await callModel(correctMessages(text), 2200, byok ? provider : null, retryOpt);
      const parsed = parseJsonLoose(r.content);
      if (!parsed) return send(res, 502, { ok: false, error: 'bad-json', raw: r.content.slice(0, 300) });
      const data = normalizeCorrection(parsed, text);
      if (!data) return send(res, 502, { ok: false, error: 'bad-correction', raw: r.content.slice(0, 300) });
      await cacheWrite(ck, data);
      return ok({ data }, r.usage);
    }
    if (body.task === 'gloss') {
      const items = glossItems(body.items);
      if (!items.length) return send(res, 400, { ok: false, error: 'bad-request' });
      items.sort((a, b) => a.w.localeCompare(b.w));
      const ck = sha(PROMPT_VERSION + '|gloss|' + model + '|' + JSON.stringify(items));
      const hit = await cacheRead(ck);
      if (hit) return cached({ items: hit.data });
      const r = await callModel(glossMessages(items), 600, byok ? provider : null, retryOpt);
      const parsed = parseJsonLoose(r.content);
      if (!parsed) return send(res, 502, { ok: false, error: 'bad-json', raw: r.content.slice(0, 300) });
      const map = normalizeGlosses(parsed, items);
      const data = [...map.entries()].map(([w, v]) => ({ w, pos: v.pos, zh: v.zh }));
      await cacheWrite(ck, data);
      return ok({ items: data }, r.usage);
    }
    if (body.task === 'grammar') {
      const sentence = String(body.sentence || '').trim().slice(0, 600);
      if (!sentence) return send(res, 400, { ok: false, error: 'bad-request' });
      const ck = sha(PROMPT_VERSION + '|grammar|' + model + '|' + sentence);
      const hit = await cacheRead(ck);
      if (hit) return cached({ data: hit.data });
      const r = await callModel(grammarMessages(sentence), 1200, byok ? provider : null, retryOpt);
      const parsed = parseJsonLoose(r.content);
      if (!parsed) return send(res, 502, { ok: false, error: 'bad-json', raw: r.content.slice(0, 300) });
      const data = normalizeGrammar(parsed, sentence);
      const main = Object.assign({}, data);
      delete main.dropped;
      await cacheWrite(ck, main);
      return ok({ data: main, dropped: data.dropped }, r.usage);
    }
    if (body.task === 'phrase') {
      const text = String(body.text || '').replace(/\s+/g, ' ').trim().slice(0, 300);
      const count = Number(body.count);
      if (!text || !Number.isInteger(count) || count < 3 || count > 40) return send(res, 400, { ok: false, error: 'bad-request' });
      const ck = sha(PROMPT_VERSION + '|phrase-v2|' + model + '|' + count + '|' + text);
      const hit = await cacheRead(ck);
      if (hit) return cached({ data: hit.data });
      const r = await callModel(phraseMessages(text, count), 300, byok ? provider : null, retryOpt);
      const parsed = parseJsonLoose(r.content);
      if (!parsed) return send(res, 502, { ok: false, error: 'bad-json', raw: r.content.slice(0, 300) });
      const data = normalizePhrase(parsed, count);
      if (!data) return ok({ data: null }, r.usage);
      await cacheWrite(ck, data);
      return ok({ data }, r.usage);
    }
    if (body.task === 'translate') {
      const sentences = (Array.isArray(body.sentences) ? body.sentences : [])
        .map((s) => String(s || '').trim().slice(0, 600)).filter(Boolean).slice(0, 8);
      if (!sentences.length) return send(res, 400, { ok: false, error: 'bad-request' });
      const ck = sha(PROMPT_VERSION + '|translate|' + model + '|' + JSON.stringify(sentences));
      const hit = await cacheRead(ck);
      if (hit) return cached({ items: hit.data });
      const r = await callModel(translateMessages(sentences), 1400, byok ? provider : null, retryOpt);
      const parsed = parseJsonLoose(r.content);
      if (!parsed) return send(res, 502, { ok: false, error: 'bad-json', raw: r.content.slice(0, 300) });
      const map = normalizeTranslations(parsed, sentences);
      const data = [...map.entries()].map(([i, zh]) => ({ i, zh }));
      await cacheWrite(ck, data);
      return ok({ items: data }, r.usage);
    }
    if (body.task === 'align') {
      const sentence = String(body.sentence || '').trim().slice(0, 600);
      const reference = String(body.reference || '').trim().slice(0, 400);
      const occurrences = Array.isArray(body.occurrences) ? body.occurrences.slice(0, 12).map(x => Number.isInteger(x) ? x : null) : [];
      const blanks = (Array.isArray(body.blanks) ? body.blanks : []).map((w) => String(w || '').trim().slice(0, 40)).filter(Boolean).slice(0, 12);
      if (!sentence || !blanks.length) return send(res, 400, { ok: false, error: 'bad-request' });
      const ck = sha(PROMPT_VERSION + '|align|' + model + '|' + sentence + '|' + JSON.stringify([blanks, reference, occurrences]));
      const hit = await cacheRead(ck);
      if (hit) return cached({ data: hit.data });
      const r = await callModel(alignMessages(sentence, blanks, reference, occurrences), 800, byok ? provider : null, retryOpt);
      const parsed = parseJsonLoose(r.content);
      if (!parsed) return send(res, 502, { ok: false, error: 'bad-json', raw: r.content.slice(0, 300) });
      const data = normalizeAlign(parsed, blanks.length, reference);
      if (!data) return send(res, 502, { ok: false, error: 'bad-align', raw: r.content.slice(0, 300) });
      await cacheWrite(ck, data);
      return ok({ data }, r.usage);
    }
    return send(res, 400, { ok: false, error: 'bad-task' });
  } catch (err) {
    return send(res, 502, { ok: false, error: 'upstream', message: String(err && err.message || err).slice(0, 300) });
  }
}

async function handleAuth(req, res, url) {
  const pathname = url.split('?')[0];
  if (!originOk(req)) return send(res, 403, { ok: false, error: 'bad-origin' });
  if (pathname === '/api/auth/register' && req.method === 'POST') return handleRegister(req, res);
  if (pathname === '/api/auth/login' && req.method === 'POST') return handleLogin(req, res);
  if (pathname === '/api/auth/logout' && req.method === 'POST') {
    const token = parseCookies(req.headers.cookie).sid;
    if (token) deleteSession(token);
    res.setHeader('set-cookie', clearCookie());
    return send(res, 200, { ok: true });
  }
  return false;
}

const server = createServer(async (req, res) => {
  const url = req.url || '/';
  const pathname = url.split('?')[0];
  dbReady();

  if (pathname.startsWith('/api/')) {
    if (req.method === 'POST' && !originOk(req)) return send(res, 403, { ok: false, error: 'bad-origin' });
    if (pathname === '/api/auth/register' || pathname === '/api/auth/login' || pathname === '/api/auth/logout') {
      return handleAuth(req, res, url);
    }
    const { user } = await currentUser(req);
    // 静态 PWA 用这个探测「有没有后端」；接口保留，不要求 PWA 调用。
    if (pathname === '/api/health' && req.method === 'GET') {
      return send(res, 200, { ok: true, app: 'evs', backend: true, version: '1.0.0' });
    }
    if(pathname==='/api/folio/balance' && req.method==='GET'){
      res.setHeader('Cache-Control','private, no-store');
      if(!user)return send(res,401,{ok:false});
      return send(res,200,{credits:user.credits,spent:monthUsage(user.id).credits,history:creditHistory(user.id)});
    }
    if (pathname==='/api/ai/balance' && req.method==='GET') {
      res.setHeader('Cache-Control','private, no-store');
      const c=cfg();
      if (!c.key || user?.email!==ADMIN_EMAIL || !/^https:\/\/api\.deepseek\.com(?:\/v1)?$/.test(c.base)) return send(res,404,{ok:false});
      try {
        const r=await fetch('https://api.deepseek.com/user/balance',{headers:{Authorization:'Bearer '+c.key},redirect:'error',signal:AbortSignal.timeout(6000)});
        if(!r.ok)throw Error();
        const {is_available,balance_infos}=await r.json();
        return send(res,200,{is_available,balance_infos});
      } catch {return send(res,502,{ok:false})}
    }
    if (pathname === '/api/ai/status') {
      const c = cfg();
      return send(res, 200, { ok: true, configured: Boolean(c.key), balanceSupported:Boolean(c.key && user?.email===ADMIN_EMAIL && /^https:\/\/api\.deepseek\.com(?:\/v1)?$/.test(c.base)), model: c.model, base: c.base, promptVersion: PROMPT_VERSION, login: Boolean(user), byok: true, cloud: Boolean(c.key) });
    }
    // 价格与充值包是公开信息，未登录也能看
    if (pathname === '/api/billing/plans' && req.method === 'GET') return handleBilling(req, res, user, url);
    // 自带 Key 的请求不需要登录；云端模式在 handleAi 里再拦。
    if (pathname === '/api/ai' && req.method === 'POST') return handleAi(req, res, user);
    if (!user) return send(res, 401, { ok: false, error: 'login-required' });
    if (pathname === '/api/me' && req.method === 'GET') return handleMe(req, res, user);
    if (pathname.startsWith('/api/history')) return handleHistory(req, res, user, url);
    if (pathname.startsWith('/api/billing')) return handleBilling(req, res, user, url);
    return send(res, 404, { ok: false, error: 'not-found' });
  }

  const target = resolveSafe(url);
  if (!target) {
    res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('403 forbidden');
    return;
  }
  const info = await stat(target).catch(() => null);
  if (!info || !info.isFile()) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('404 ' + url);
    return;
  }
  const ext = path.extname(target);
  const headers = { 'content-type': TYPES.get(ext) || 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin' };
  // 字典为静态资源，部署新版时重新验证。
  if (ext === '.json' && target.includes('/src/data/')) {
    headers['cache-control']='private, max-age=3600';
    headers.etag='"'+info.size+'-'+Math.floor(info.mtimeMs)+'"';
    if(req.headers['if-none-match']===headers.etag){res.writeHead(304,headers);res.end();return;}
  }
  if (ext === '.html') {
    headers['content-security-policy'] = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; font-src 'self' data:; frame-ancestors " + (['ai.html','legal.html'].includes(path.basename(target)) ? "'self'" : "'none'");
  }
  res.writeHead(200, headers);
  createReadStream(target).pipe(res);
});

async function ensureAdminAccount() {
  if (!ADMIN_PASSWORD) {
    console.warn('未设置 ADMIN_PASSWORD：管理员账号未创建，注册已关闭，当前无法登录。');
    return;
  }
  const u = await upsertAdmin(ADMIN_EMAIL, await hashPassword(ADMIN_PASSWORD), ADMIN_CREDITS);
  console.log('管理员账号：' + u.email + '（注册已关闭，仅此账号可登录）');
}

await ensureAdminAccount();

server.listen(PORT, HOST, () => {
  const c = cfg();
  console.log('已启动： http://127.0.0.1:' + PORT + '/');
  console.log('AI：' + (c.key ? '已配置（' + c.model + '）' : '未配置，缺 DEEPSEEK_API_KEY（写入 .env 即可）'));
  console.log('模式：单管理员，注册已关闭；管理员积分 ' + ADMIN_CREDITS);
});
