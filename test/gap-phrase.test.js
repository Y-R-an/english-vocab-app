import test from 'node:test';
import assert from 'node:assert/strict';
import { tokenizeDocument } from '../src/tokenizer.js';
import { classifySelection, localGap, gapPhrase, restoreGap, recommendPhrase, selectedPhrase, restoreSelection } from '../src/gap-phrase.js';

const tokensOf = text => tokenizeDocument(text).tokens;
const wordsOf = text => tokensOf(text).filter(t => t.kind === 'word');

test('短搭配和多词搭配只保留两端，支持大小写和标点', () => {
  for (const [input, expected, indices] of [
    ['as tall as', 'as … as', [0, 2]],
    ['As tall and thin as', 'As … as', [0, 4]],
    ['take the cost into account', 'take … into account', [0, 3, 4]],
    ['not only tall, but also', 'not only … but also', [0, 1, 4, 5]],
  ]) {
    const words = wordsOf(input);
    const p = gapPhrase(words, localGap(words));
    assert.equal(p.text, expected);
    assert.deepEqual(p.gis, indices);
    assert.deepEqual(restoreGap(tokensOf(input), p.text, p.gap), p);
  }
});

test('不把相邻词、普通短语或跨句选区拆开', () => {
  for (const text of ['as as', 'in the light', 'as tall. As', 'take into account']) {
    assert.equal(localGap(wordsOf(text)), null);
  }
  assert.equal(gapPhrase(wordsOf('a b c'), {head: 2, tail: 1}), null);
});

test('在重复结构中恢复实际选区，旧记录按完整单词匹配', () => {
  const tokens = tokensOf('He was as tall as me and as quick as you.');
  assert.deepEqual(restoreGap(tokens, 'as … as', {from: 7, to: 9}).gis, [7, 9]);
  assert.deepEqual(restoreGap(tokens, 'as...as').gis, [2, 4]);
  assert.equal(restoreGap(tokensOf('He was as tall.'), 'as … as'), null);
});

test('弹窗推荐区分连续表达、两段及三段短语', () => {
  for (const [text, gis] of [
    ['as well as', [0, 1, 2]], ['as soon as', [0, 1, 2]],
    ['as tall as', [0, 2]], ['too heavy for me to', [0, 2, 4]],
    ['from London via Paris to', [0, 2, 4]],
  ]) assert.deepEqual(recommendPhrase(wordsOf(text)).gis, gis);
});

test('手选可排除首尾词及多个中间词，按原文顺序预览和恢复', () => {
  const doc = tokenizeDocument('It was too heavy for me to lift.');
  const words = doc.tokens.filter(t => t.kind === 'word');
  const match = selectedPhrase(doc, words, new Set([6, 2, 4]));
  assert.equal(match.text, 'too … for … to');
  assert.deepEqual(match.segments, [[2], [4], [6]]);
  assert.deepEqual(restoreSelection(doc, match.text, match.gap), match);
  assert.equal(restoreSelection(doc, 'too … to', match.gap), null);
  assert.equal(selectedPhrase(doc, words, new Set()), null);
});

test('先判断句界和完整句，再判断相邻双词和跨逗号的短语', () => {
  const doc = tokenizeDocument('Wait here. Birds fly high, then rest. Stay home.');
  const kind = (a, b) => classifySelection(doc, a, b).kind;
  assert.equal(kind(0, 1), 'sentence');
  assert.equal(kind(3, 7), 'picker');
  assert.equal(kind(4, 5), 'pair');
  assert.equal(kind(5, 7), 'picker');
  assert.equal(kind(3, 8), 'sentence');
  assert.equal(kind(9, 3), 'sentence');
  assert.equal(kind(2, 8), 'crossed');
  assert.equal(kind(8, 10), 'crossed');
  assert.equal(kind(10, 3), 'crossed');
  assert.equal(kind(2, 3), 'crossed');
  assert.equal(kind(4, 4), 'word');
});

test('小数、缩写与省略号不误判为句末，下一句小写开头也能识别句界', () => {
  const doc = tokenizeDocument('Dr. Smith paused… then ran 3.5 miles. he stopped。Now go.');
  assert.deepEqual(doc.paragraphs[0].sentences.map(s=>s.text),
    ['Dr. Smith paused… then ran 3.5 miles.', 'he stopped。', 'Now go.']);
  const gi = word => doc.tokens.find(t => t.text === word).gi;
  assert.equal(classifySelection(doc, gi('Dr'), gi('miles')).kind, 'sentence');
  assert.equal(classifySelection(doc, gi('miles'), gi('he')).kind, 'crossed');
});
