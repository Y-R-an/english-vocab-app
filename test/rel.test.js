import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const REL = JSON.parse(readFileSync(new URL('../src/data/rel.json', import.meta.url), 'utf8'));
const WORDS = JSON.parse(readFileSync(new URL('../src/data/words.json', import.meta.url), 'utf8'));
const CAPS = { s: 6, r: 3, f: 5, a: 3 };
const KEYS = Object.keys(REL);

test('rel.json 规模合理', () => {
  assert.ok(KEYS.length > 10000, '有数据的词应超过 1 万，实际 ' + KEYS.length);
});

test('每条只含 s/r/f/a，且不超上限、不含自身', () => {
  for (const w of KEYS) {
    const e = REL[w];
    for (const k of Object.keys(e)) {
      assert.ok(CAPS[k], w + ' 出现了未定义的组 ' + k);
      assert.ok(Array.isArray(e[k]) && e[k].length <= CAPS[k], w + '.' + k + ' 超出上限');
      assert.ok(e[k].indexOf(w) < 0, w + '.' + k + ' 包含自身');
      assert.equal(new Set(e[k]).size, e[k].length, w + '.' + k + ' 有重复');
    }
  }
});

test('联想词都能在词表里查到', () => {
  const missing = [];
  for (const w of KEYS) for (const k of Object.keys(REL[w])) for (const x of REL[w][k]) if (!WORDS[x]) missing.push(w + '.' + k + '→' + x);
  assert.equal(missing.length, 0, '不在 words.json 里的联想词：' + missing.slice(0, 5).join(', '));
});

test('抽样：同族只连带同词干的词', () => {
  assert.deepEqual(REL.resilience.f, ['resilient']);
  assert.ok(REL.prevail.f.includes('prevailing'));
  assert.ok(REL.hero.f.includes('heroic'));
  assert.equal(REL.resilience.r, undefined, 'resilience 不该有「相关」噪音');
});

test('抽样：近义来自中文释义交集，不是随便扯', () => {
  assert.ok(REL.tale.s.includes('story'));
  assert.ok(REL.story.s.includes('tale'));
});
