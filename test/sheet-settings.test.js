import test from 'node:test';
import assert from 'node:assert/strict';
import { todayTitle, shuffledOrder } from '../public/sheet-settings.js';

test('默认标题使用本机日期，跨年和月底不受 UTC 日期影响', () => {
  assert.equal(todayTitle(new Date(2026, 0, 1, 0, 1)), '2026年1月1日 默写清单');
  assert.equal(todayTitle(new Date(2026, 11, 31, 23, 59)), '2026年12月31日 默写清单');
});

test('分区乱序不遗漏或重复题目，重新打乱不会沿用相同顺序', () => {
  assert.deepEqual(shuffledOrder(0), []);
  assert.deepEqual(shuffledOrder(1), [0]);
  for (const count of [2, 3, 20, 150]) {
    const original = Array.from({length:count}, (_, i) => i);
    const first = shuffledOrder(count, [], () => .9999);
    assert.notDeepEqual(first, original);
    const next = shuffledOrder(count, first, () => .9999);
    assert.notDeepEqual(first, next);
    for (const order of [first,next]) assert.deepEqual([...order].sort((a,b) => a-b), original);
  }
});
