import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildFreqLevels, rankFrequencyWords } from '../src/freq-level.js';

const words = (pairs) => Object.fromEntries(pairs.map(([base, count, passages]) => [base, { count, passages }]));

test('按排名四等分，四档数量尽量相等', () => {
  const data = words([['a', 8, 8], ['b', 7, 7], ['c', 6, 6], ['d', 5, 5], ['e', 4, 4], ['f', 3, 3], ['g', 2, 2], ['h', 1, 1]]);
  const levels = buildFreqLevels(data);
  assert.deepEqual([...levels.entries()].map(([k, v]) => [k, v]), [
    ['a', 0], ['b', 0], ['c', 1], ['d', 1], ['e', 2], ['f', 2], ['g', 3], ['h', 3],
  ]);
});

test('同频词依次按篇数、年份、首现、字母序排', () => {
  const data = {
    b: { count: 2, passages: 1, years: { 2020: 2 }, first: 2020 },
    a: { count: 2, passages: 2, years: { 2019: 1, 2020: 1 }, first: 2019 },
    d: { count: 1, passages: 2, years: { 2020: 1 }, first: 2020 },
    c: { count: 1, passages: 1, years: { 2020: 1 }, first: 2020 },
  };
  assert.deepEqual(rankFrequencyWords(data).map(([k]) => k), ['a', 'b', 'd', 'c']);
});

test('空表与单表不炸', () => {
  assert.equal(buildFreqLevels({}).size, 0);
  assert.deepEqual([...buildFreqLevels({ only: { count: 1 } }).entries()], [['only', 0]]);
});

test('真实词频表：5510 个词都有 0–3 档，四档各约四分之一', () => {
  const freq = JSON.parse(readFileSync(new URL('../src/data/exam-freq.json', import.meta.url), 'utf8'));
  const levels = buildFreqLevels(freq.words);
  assert.equal(levels.size, 5510);
  const sizes = [0, 0, 0, 0];
  for (const v of levels.values()) {
    assert.ok(v >= 0 && v <= 3);
    sizes[v]++;
  }
  assert.deepEqual(sizes, [1378, 1377, 1378, 1377]);
  assert.equal(levels.get('the'), 0);
  assert.equal(levels.get('x-ray'), 3);
});
