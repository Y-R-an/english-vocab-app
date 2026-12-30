import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FREE_CREDITS } from './credits.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DEFAULT_DB = path.join(ROOT, 'data', 'app.db');

let db = null;

export function openDb(file = process.env.DB_PATH || DEFAULT_DB) {
  if (db) return db;
  mkdirSync(path.dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(
    [
      "CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, pass TEXT NOT NULL, created_at INTEGER NOT NULL, credits INTEGER NOT NULL DEFAULT 0, plan TEXT NOT NULL DEFAULT 'free', plan_until INTEGER NOT NULL DEFAULT 0);",
      'CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);',
      'CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);',
      'CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, delta INTEGER NOT NULL, reason TEXT NOT NULL, meta TEXT, created_at INTEGER NOT NULL);',
      'CREATE INDEX IF NOT EXISTS idx_ledger_user ON ledger(user_id, id DESC);',
      'CREATE TABLE IF NOT EXISTS usage (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, task TEXT NOT NULL, prompt_tokens INTEGER NOT NULL DEFAULT 0, completion_tokens INTEGER NOT NULL DEFAULT 0, credits INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);',
      'CREATE INDEX IF NOT EXISTS idx_usage_user ON usage(user_id, id DESC);',
      'CREATE TABLE IF NOT EXISTS history (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, title TEXT NOT NULL, payload TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);',
      'CREATE INDEX IF NOT EXISTS idx_history_user ON history(user_id, updated_at DESC);',
      'CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, ref TEXT NOT NULL, amount_cents INTEGER NOT NULL, credits INTEGER NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL);',
      'CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id, created_at DESC);',
    ].join('\n'),
  );
  return db;
}

export const now = () => Date.now();

export function publicUser(row) {
  if (!row) return null;
  return { id: row.id, email: row.email, credits: row.credits, plan: row.plan, planUntil: row.plan_until, createdAt: row.created_at };
}

export function createUser(email, pass) {
  const d = openDb();
  const id = randomUUID();
  const t = now();
  d.prepare('INSERT INTO users (id, email, pass, created_at, credits) VALUES (?,?,?,?,?)').run(id, String(email).trim().toLowerCase(), pass, t, FREE_CREDITS);
  d.prepare('INSERT INTO ledger (user_id, delta, reason, meta, created_at) VALUES (?,?,?,?,?)').run(id, FREE_CREDITS, 'signup', null, t);
  return userById(id);
}

export const userByEmail = (email) => openDb().prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').trim().toLowerCase());
export const userById = (id) => openDb().prepare('SELECT * FROM users WHERE id = ?').get(id);

/**
 * 单管理员模式：启动时把 ADMIN_EMAIL 建成（或更新成）唯一管理员。
 * pass 必须是已经 hashPassword 过的字符串；credits 只补不扣，避免每次重启重置余额。
 */
export async function upsertAdmin(email, pass, credits = 100000) {
  const d = openDb();
  const e = String(email || '').trim().toLowerCase();
  let row = userByEmail(e);
  if (!row) {
    row = createUser(e, pass);
  } else {
    d.prepare('UPDATE users SET pass = ? WHERE id = ?').run(pass, row.id);
  }
  const until = now() + 10 * 365 * 86400000;
  d.prepare("UPDATE users SET plan = 'pro', plan_until = ? WHERE id = ?").run(until, row.id);
  if (Number(row.credits) < credits) addCredits(row.id, credits - Number(row.credits), 'admin-grant');
  return userById(row.id);
}

export function addCredits(userId, delta, reason, meta = null) {
  const d = openDb();
  const t = now();
  d.prepare('UPDATE users SET credits = MAX(0, credits + ?) WHERE id = ?').run(delta, userId);
  d.prepare('INSERT INTO ledger (user_id, delta, reason, meta, created_at) VALUES (?,?,?,?,?)').run(userId, delta, reason, meta, t);
  return userById(userId);
}

export function spendCredits(userId, credits, task, usage) {
  const d = openDb();
  const t = now();
  d.prepare('UPDATE users SET credits = MAX(0, credits - ?) WHERE id = ?').run(credits, userId);
  d.prepare('INSERT INTO ledger (user_id, delta, reason, meta, created_at) VALUES (?,?,?,?,?)').run(userId, -credits, 'ai:' + task, JSON.stringify(usage || {}), t);
  d.prepare('INSERT INTO usage (user_id, task, prompt_tokens, completion_tokens, credits, created_at) VALUES (?,?,?,?,?,?)')
    .run(userId, task, Number(usage && usage.prompt_tokens || 0), Number(usage && usage.completion_tokens || 0), credits, t);
  return userById(userId);
}

export function setPlan(userId, planId, until) {
  openDb().prepare('UPDATE users SET plan = ?, plan_until = ? WHERE id = ?').run(planId, until, userId);
  return userById(userId);
}

export function createSession(userId, days) {
  const d = openDb();
  const token = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
  const t = now();
  d.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?,?,?,?)').run(token, userId, t, t + days * 86400000);
  return token;
}

export function sessionUser(token) {
  if (!token) return null;
  const d = openDb();
  const row = d.prepare('SELECT user_id, expires_at FROM sessions WHERE token = ?').get(token);
  if (!row) return null;
  if (row.expires_at < now()) {
    d.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return userById(row.user_id);
}

export const deleteSession = (token) => openDb().prepare('DELETE FROM sessions WHERE token = ?').run(token);

export function saveHistory(userId, kind, title, payload) {
  const d = openDb();
  const id = randomUUID();
  const t = now();
  d.prepare('INSERT INTO history (id, user_id, kind, title, payload, created_at, updated_at) VALUES (?,?,?,?,?,?,?)')
    .run(id, userId, kind, String(title).slice(0, 120), JSON.stringify(payload), t, t);
  return id;
}

export function listHistory(userId, limit = 50) {
  return openDb().prepare('SELECT id, kind, title, created_at, updated_at, length(payload) AS size FROM history WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?').all(userId, limit);
}

export const getHistory = (userId, id) => openDb().prepare('SELECT * FROM history WHERE user_id = ? AND id = ?').get(userId, id);

export function updateHistoryTitle(userId, id, title) {
  return openDb().prepare('UPDATE history SET title = ? WHERE user_id = ? AND id = ?')
    .run(String(title).slice(0, 120), userId, id).changes > 0;
}

export const deleteHistory = (userId, id) => openDb().prepare('DELETE FROM history WHERE user_id = ? AND id = ?').run(userId, id).changes > 0;

export const countHistory = (userId) => openDb().prepare('SELECT COUNT(*) AS n FROM history WHERE user_id = ?').get(userId).n;

export function monthUsage(userId) {
  const since = now() - 30 * 86400000;
  return openDb().prepare('SELECT COALESCE(SUM(credits),0) AS credits, COALESCE(SUM(prompt_tokens+completion_tokens),0) AS tokens, COUNT(*) AS calls FROM usage WHERE user_id = ? AND created_at >= ?').get(userId, since);
}

export function createOrder(userId, kind, ref, amountCents, credits) {
  const id = randomUUID();
  openDb().prepare('INSERT INTO orders (id, user_id, kind, ref, amount_cents, credits, status, created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(id, userId, kind, ref, amountCents, credits, 'mock-paid', now());
  return id;
}

export function creditHistory(userId){
  return openDb().prepare('SELECT delta,reason,created_at FROM ledger WHERE user_id=? ORDER BY id DESC LIMIT 30').all(userId);
}
