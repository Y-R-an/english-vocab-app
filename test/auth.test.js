import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword, validEmail, validPassword, parseCookies, newToken } from '../src/auth.js';

test('密码只存 scrypt 哈希，能校验且不泄露明文', async () => {
  const h = await hashPassword('correct horse battery');
  assert.equal(h.split('$')[0], 'scrypt');
  assert.equal(h.split('$').length, 6);
  assert.ok(!h.includes('correct horse'));
  assert.equal(await verifyPassword('correct horse battery', h), true);
  assert.equal(await verifyPassword('wrong password', h), false);
  assert.equal(await verifyPassword('correct horse battery', 'garbage'), false);
});

test('邮箱与密码的基本校验', () => {
  assert.equal(validEmail('a@b.co'), true);
  assert.equal(validEmail('not-an-email'), false);
  assert.equal(validPassword('12345678'), true);
  assert.equal(validPassword('1234567'), false);
});

test('cookie 解析与会话 token', () => {
  assert.deepEqual(parseCookies('a=1; sid=abc; b=2'), { a: '1', sid: 'abc', b: '2' });
  assert.deepEqual(parseCookies(''), {});
  const t = newToken();
  assert.equal(t.length, 64);
  assert.notEqual(newToken(), t);
});
