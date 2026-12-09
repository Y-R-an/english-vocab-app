import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.DB_PATH = path.join(mkdtempSync(path.join(tmpdir(), 'vocab-db-')), 'test.db');
const db = await import('../src/db.js');

test('注册送 100 积分，扣分写流水与用量', () => {
  const u = db.createUser('a@b.co', 'hash');
  assert.equal(u.credits, 100);
  assert.equal(u.plan, 'free');
  const after = db.spendCredits(u.id, 3, 'gloss', { prompt_tokens: 10, completion_tokens: 5 });
  assert.equal(after.credits, 97);
  const m = db.monthUsage(u.id);
  assert.equal(m.credits, 3);
  assert.equal(m.tokens, 15);
  assert.equal(m.calls, 1);
});

test('历史记录的保存、列表、读取与删除', () => {
  const u = db.createUser('c@d.co', 'hash');
  const id = db.saveHistory(u.id, 'sheet', '词汇清单 · 4 词', { v: 1, words: [] });
  assert.equal(db.countHistory(u.id), 1);
  const list = db.listHistory(u.id);
  assert.equal(list[0].id, id);
  assert.equal(JSON.parse(db.getHistory(u.id, id).payload).v, 1);
  assert.equal(db.getHistory('someone-else', id), undefined);
  assert.equal(db.deleteHistory(u.id, id), true);
  assert.equal(db.countHistory(u.id), 0);
});

test('会话过期即失效', () => {
  const u = db.createUser('e@f.co', 'hash');
  const token = db.createSession(u.id, -1);
  assert.equal(db.sessionUser(token), null);
  const good = db.createSession(u.id, 1);
  assert.equal(db.sessionUser(good).id, u.id);
  db.deleteSession(good);
  assert.equal(db.sessionUser(good), null);
});