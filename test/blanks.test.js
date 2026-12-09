import test from 'node:test';
import assert from 'node:assert/strict';
import { tokenizeSentence } from '../src/tokenizer.js';
import { pickSentenceBlanks, MAX_WORD_BLANKS, MAX_FUNC_BLANKS } from '../src/blanks.js';

const toks = (s) => tokenizeSentence(s, 0, s.length);
const pick = (s, bands, opts = {}) => {
  const map = new Map(Object.entries(bands));
  const set = pickSentenceBlanks(toks(s), { bandOf: (b) => map.get(b) || null, ...opts });
  return [...set].sort((a, b) => a - b).map((i) => toks(s)[i].text);
};

test('句子默认留空有上限：清单词最多 3 个、介词代词最多 2 个', () => {
  const s = 'People who generate tales of struggle and redemption from their own lives appear to have much better mental health.';
  const bands = {
    people: 'base', generate: 'high', tale: 'mid', struggle: 'mid',
    redemption: 'out', life: 'base', appear: 'base', mental: 'low', health: 'base',
  };
  const out = pick(s, bands);
  assert.ok(out.length <= MAX_WORD_BLANKS + MAX_FUNC_BLANKS, '总数不超过上限，实际 ' + out.length);
  const listWords = ['generate', 'tales', 'struggle', 'redemption', 'lives', 'appear', 'mental'];
  const blankedWords = out.filter((w) => listWords.includes(w.toLowerCase()));
  assert.ok(blankedWords.length <= MAX_WORD_BLANKS, '清单词不超过 ' + MAX_WORD_BLANKS + ' 个');
  assert.ok(out.includes('who') || out.includes('of') || out.includes('from'), '介词代词有关系词会被挖');
});

test('难的词优先：Level 4 > 3 > 2 > 1 > 0', () => {
  const s = 'The resilience of the hero tale survived every setback and struggle.';
  const bands = { resilience: 'out', hero: 'base', tale: 'mid', setback: 'high', struggle: 'mid', survive: 'base' };
  const out = pick(s, bands);
  assert.ok(out.includes('resilience'), 'Level 4 必选');
  assert.ok(out.includes('setback'), 'Level 3 次之');
  assert.ok(!out.includes('hero'), 'Level 0 让位给四档里的难词');
});

test('一个清单词都没有时，只挖介词、代词、关系词，且不超过 2 个', () => {
  const s = 'She put it on the table with care.';
  const out = pick(s, {});
  assert.ok(out.length <= MAX_FUNC_BLANKS, '实际 ' + out.length);
  assert.ok(out.every((w) => ['she', 'it', 'on', 'with'].includes(w.toLowerCase())), '只有功能词：' + out.join('/'));
  assert.deepEqual(pick(s, {}, { wantFunc: false }), [], '关掉功能词就一个都不挖');
});

test('显式传上限时按传入值收', () => {
  const s = 'People who generate tales of struggle and redemption from their own lives appear.';
  const bands = { generate: 'high', tale: 'mid', struggle: 'mid', redemption: 'out', appear: 'base' };
  assert.equal(pick(s, bands, { maxWords: 1, maxFunc: 0 }).length, 1);
});
