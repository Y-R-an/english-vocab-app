import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FREE_CREDITS } from './credits.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DEFAULT_DB = path.join(ROOT, 'data', 'app.json');

let db = null;
let file = null;

const empty = () => ({
  users: [], sessions: [], ledger: [], usage: [], history: [], orders: [],
  seq: { ledger: 0, usage: 0 },
});

export function openDb(f = process.env.DB_PATH || DEFAULT_DB) {
  if (db) return db;
  file = /\.json$/i.test(f) ? f : f + '.json';
  mkdirSync(path.dirname(file), { recursive: true });
  if (existsSync(file)) {
    db = JSON.parse(readFileSync(file, 'utf8'));
  } else {
    db = empty();
  }
  const base = empty();
  for (const key of Object.keys(base)) {
    if (db[key] === undefined) db[key] = base[key];
  }
  return db;
}

function save() {
  if (!file) openDb();
  const tmp = file + '.tmp';
  writeFileSync(tmp, JSON.stringify(db, null, 1));
  renameSync(tmp, file);
}

export const now = () => Date.now();

export function publicUser(row) {
  if (!row) return null;
  return { id: row.id, email: row.email, credits: row.credits, plan: row.plan, planUntil: row.plan_until, createdAt: row.created_at };
}

export function createUser(email, pass) {
  const d = openDb();
  const e = String(email || '').trim().toLowerCase();
  if (d.users.some((u) => u.email === e)) throw new Error('UNIQUE constraint failed: users.email');
  const id = randomUUID();
  const t = now();
  const row = { id, email: e, pass, created_at: t, credits: FREE_CREDITS, plan: 'free', plan_until: 0 };
  d.users.push(row);
  d.ledger.push({ id: ++d.seq.ledger, user_id: id, delta: FREE_CREDITS, reason: 'signup', meta: null, created_at: t });
  save();
  return row;
}

export const userByEmail = (email) => openDb().users.find((u) => u.email === String(email || '').trim().toLowerCase()) || null;
export const userById = (id) => openDb().users.find((u) => u.id === id) || null;

export async function upsertAdmin(email, pass, credits = 100000) {
  const d = openDb();
  const e = String(email || '').trim().toLowerCase();
  let row = userByEmail(e);
  if (!row) {
    row = createUser(e, pass);
  } else {
    row.pass = pass;
  }
  row.plan = 'pro';
  row.plan_until = now() + 10 * 365 * 86400000;
  if (Number(row.credits) < credits) addCredits(row.id, credits - Number(row.credits), 'admin-grant');
  save();
  return userById(row.id);
}

export function addCredits(userId, delta, reason, meta = null) {
  const d = openDb();
  const row = userById(userId);
  if (!row) return null;
  row.credits = Math.max(0, Number(row.credits) + Number(delta));
  d.ledger.push({ id: ++d.seq.ledger, user_id: userId, delta: Number(delta), reason, meta, created_at: now() });
  save();
  return row;
}

export function spendCredits(userId, credits, task, usage) {
  const d = openDb();
  const row = userById(userId);
  if (!row) return null;
  const t = now();
  row.credits = Math.max(0, Number(row.credits) - Number(credits));
  d.ledger.push({ id: ++d.seq.ledger, user_id: userId, delta: -Number(credits), reason: 'ai:' + task, meta: JSON.stringify(usage || {}), created_at: t });
  d.usage.push({
    id: ++d.seq.usage, user_id: userId, task,
    prompt_tokens: Number(usage && usage.prompt_tokens || 0),
    completion_tokens: Number(usage && usage.completion_tokens || 0),
    credits: Number(credits), created_at: t,
  });
  save();
  return row;
}

export function setPlan(userId, planId, until) {
  const row = userById(userId);
  if (!row) return null;
  row.plan = planId;
  row.plan_until = until;
  save();
  return row;
}

export function createSession(userId, days) {
  const d = openDb();
  const token = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
  const t = now();
  d.sessions.push({ token, user_id: userId, created_at: t, expires_at: t + days * 86400000 });
  save();
  return token;
}

export function sessionUser(token) {
  if (!token) return null;
  const d = openDb();
  const row = d.sessions.find((s) => s.token === token);
  if (!row) return null;
  if (row.expires_at < now()) {
    d.sessions = d.sessions.filter((s) => s.token !== token);
    save();
    return null;
  }
  return userById(row.user_id);
}

export function deleteSession(token) {
  const d = openDb();
  const before = d.sessions.length;
  d.sessions = d.sessions.filter((s) => s.token !== token);
  if (d.sessions.length !== before) save();
  return { changes: before - d.sessions.length };
}

export function saveHistory(userId, kind, title, payload) {
  const d = openDb();
  const id = randomUUID();
  const t = now();
  d.history.push({ id, user_id: userId, kind, title: String(title).slice(0, 120), payload: JSON.stringify(payload), created_at: t, updated_at: t });
  save();
  return id;
}

export function listHistory(userId, limit = 50) {
  return openDb().history
    .filter((h) => h.user_id === userId)
    .sort((a, b) => b.updated_at - a.updated_at)
    .slice(0, limit)
    .map((h) => ({ id: h.id, kind: h.kind, title: h.title, created_at: h.created_at, updated_at: h.updated_at, size: Buffer.byteLength(h.payload, 'utf8') }));
}

export const getHistory = (userId, id) => openDb().history.find((h) => h.user_id === userId && h.id === id) || null;

export function updateHistoryTitle(userId, id, title) {
  const d = openDb();
  const row = d.history.find((h) => h.user_id === userId && h.id === id);
  if (!row) return false;
  row.title = String(title).slice(0, 120);
  save();
  return true;
}

export function deleteHistory(userId, id) {
  const d = openDb();
  const before = d.history.length;
  d.history = d.history.filter((h) => !(h.user_id === userId && h.id === id));
  if (d.history.length !== before) save();
  return d.history.length !== before;
}

export const countHistory = (userId) => openDb().history.filter((h) => h.user_id === userId).length;

export function monthUsage(userId) {
  const since = now() - 30 * 86400000;
  const rows = openDb().usage.filter((u) => u.user_id === userId && u.created_at >= since);
  return {
    credits: rows.reduce((n, r) => n + Number(r.credits || 0), 0),
    tokens: rows.reduce((n, r) => n + Number(r.prompt_tokens || 0) + Number(r.completion_tokens || 0), 0),
    calls: rows.length,
  };
}

export function createOrder(userId, kind, ref, amountCents, credits) {
  const d = openDb();
  const id = randomUUID();
  d.orders.push({ id, user_id: userId, kind, ref, amount_cents: amountCents, credits, status: 'mock-paid', created_at: now() });
  save();
  return id;
}

export function creditHistory(userId){
  return openDb().ledger.filter(r=>r.user_id===userId).slice(-30).reverse().map(({delta,reason,created_at})=>({delta,reason,created_at}));
}
