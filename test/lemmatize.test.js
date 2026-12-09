import test from 'node:test';
import assert from 'node:assert/strict';
import { lemmatize } from '../src/lemmatize.js';

const CASES = [
  // [输入, 期望 base, 期望 pos, 期望 form]
  ['achieved', 'achieve', 'v', 'past-ed-silent-e'],
  ['stopped', 'stop', 'v', 'past-double'],
  ['studied', 'study', 'v', 'past-ied'],
  ['studies', 'study', 'n', 'plural-ies'],
  ['studying', 'study', 'v', 'ing-ying-y'],
  ['planning', 'plan', 'v', 'ing-double'],
  ['running', 'run', 'v', 'irregular'],
  ['facing', 'face', 'v', 'ing-silent-e'],
  ['making', 'make', 'v', 'irregular'],
  ['dying', 'die', 'v', 'ing-ying-ie'],
  ['lying', 'lie', 'v', 'irregular'],
  ['boxes', 'box', 'n', 'plural-es'],
  ['wolves', 'wolf', 'n', 'irregular'],
  ['knives', 'knife', 'n', 'irregular'],
  ['scarves', 'scarf', 'n', 'plural-ves'],
  ['children', 'child', 'n', 'irregular'],
  ['taught', 'teach', 'v', 'irregular'],
  ['took', 'take', 'v', 'irregular'],
  ['was', 'be', 'aux', 'irregular'],
  ['better', 'good', 'adj', null],
  ['biggest', 'big', 'adj', null],
  ['happier', 'happy', 'adj', null],
  ['bigger', 'big', 'adj', null],
  ["don't", 'do', null, 'negative-contraction'],
  ["isn't", 'be', null, 'negative-contraction'],
  ["I'm", 'be', null, 'contraction'],
  ["they're", 'be', null, 'contraction'],
  ["we've", 'have', null, 'contraction'],
  ["she'll", 'will', null, 'contraction'],
  ["students'", 'student', null, 'plural-s'],
  ["Earth's", 'earth', null, 'possessive'],
  ['well-known', 'well-known', 'adj', 'compound'],
  ['e.g.', 'e.g', 'abbrev', 'initialism'],
  ['U.S.', 'u.s', 'abbrev', 'initialism'],
  ['Dr.', 'dr', 'abbrev', 'abbreviation'],
  ['series', 'series', null, null],
  ['physics', 'physics', null, null],
  ['the', 'the', 'det', 'base'],
  ['quickly', 'quickly', 'adv', null],
];

test('词形还原用例表', () => {
  for (const [input, base, pos, form] of CASES) {
    const r = lemmatize(input, { sentenceInitial: false });
    assert.equal(r.base, base, input + ' -> base ' + JSON.stringify(r.base));
    if (pos !== null && pos !== undefined) {
      assert.equal(r.pos, pos, input + ' -> pos ' + JSON.stringify(r.pos));
    }
    if (form !== null && form !== undefined) {
      assert.equal(r.form, form, input + ' -> form ' + JSON.stringify(r.form));
    }
  }
});

test('还原结果作为输入时不再变化（幂等）', () => {
  for (const [input, base] of CASES) {
    const again = lemmatize(base, { sentenceInitial: false });
    assert.equal(again.base, base, input + ' 的 base「' + base + '」被二次改动为 ' + again.base);
  }
});

test('大小写不影响还原', () => {
  assert.equal(lemmatize('Achieved').base, 'achieve');
  assert.equal(lemmatize('CHILDREN').base, 'child');
});
