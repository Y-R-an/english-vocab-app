import test from 'node:test';
import assert from 'node:assert/strict';
import { creditsFor, usageCost, FREE_CREDITS, PLANS, PACKS, CREDIT_YUAN, MARKUP } from '../src/credits.js';

test('积分按 API 成本 × 2 折成，1 积分 = 0.01 元额度', () => {
  const c = usageCost({ prompt_tokens: 1_000_000, completion_tokens: 1_000_000 });
  assert.equal(c.costYuan, 10);
  assert.equal(creditsFor({ prompt_tokens: 1_000_000, completion_tokens: 1_000_000 }), Math.ceil(10 * MARKUP / CREDIT_YUAN));
  assert.equal(MARKUP, 2);
  assert.equal(CREDIT_YUAN, 0.01);
});

test('一次调用至少扣 1 积分，免费额度 100', () => {
  assert.equal(creditsFor({ prompt_tokens: 1, completion_tokens: 1 }), 1);
  assert.equal(FREE_CREDITS, 100);
});

test('套餐与充值包：订阅给积分并扩历史上限', () => {
  assert.equal(PLANS.free.history, 20);
  assert.ok(PLANS.plus.history > PLANS.free.history);
  assert.ok(PLANS.pro.history > PLANS.plus.history);
  assert.ok(PLANS.plus.credits > 0 && PLANS.plus.priceCents > 0);
  assert.ok(PACKS.length >= 2 && PACKS.every((p) => p.credits > 0 && p.priceCents > 0));
});
