import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveTitle } from '../public/local-history.js';

test('本地历史标题取正文第一句前 9 个词', () => {
  assert.equal(
    deriveTitle({ source: 'Everyone knows what makes a good story. Our hero starts their journey.' }),
    'Everyone knows what makes a good story.'
  );
  assert.equal(deriveTitle({ source: 'A short one.' }), 'A short one.');
  assert.equal(deriveTitle({ words: [{ base: 'resilience' }] }), 'resilience');
  assert.equal(deriveTitle({}), '未命名清单');
});

test('本地历史标题压平换行，超长句截断', () => {
  const title = deriveTitle({ source: 'one two three\nfour five six seven eight nine ten eleven.' });
  assert.equal(title, 'one two three four five six seven eight nine…');
});
