import test from 'node:test';
import assert from 'node:assert/strict';
import { ranges, parts, rebase } from '../public/custom.js';
import { tokenizeDocument } from '../src/tokenizer.js';
import {
  preparePhrases,
  preparePhrase,
  phraseSnapshot,
  resolvePhrases,
  localPhraseSense,
} from '../src/phrase-context.js';
import { createReview } from '../public/context-review.js';
import { createDict } from '../src/dict.js';

test('中英混排、组合符与多码位表情使用完整字素，重叠区间合并', () => {
  const text = '中👨‍👩‍👦 énd';
  const end = text.indexOf(' ');
  assert.deepEqual(
    ranges(text, [
      [2, 4],
      [0, 1],
      [end + 1, end + 2],
    ]),
    [
      [0, end],
      [end + 1, end + 3],
    ],
  );
  assert.deepEqual(
    parts({ text, ranges: [[0, end]] })
      .filter((p) => !p[1])
      .map((p) => p[0])
      .join(''),
    ' énd',
  );
});

test('前缀增删只偏移后续挖空，改动内部取消受影响区间', () => {
  const s = {
    text: 'abc中英🌈',
    ranges: [
      [1, 3],
      [4, 7],
    ],
  };
  rebase(s, '前abc中英🌈');
  assert.deepEqual(s.ranges, [
    [2, 4],
    [5, 8],
  ]);
  rebase(s, '前abD中英🌈');
  assert.deepEqual(s.ranges, [[5, 8]]);
  rebase(s, '前abD中');
  assert.deepEqual(s.ranges, []);
});

test('同形短语逐处取原句，重复请求合并，往返后无需重查', async () => {
  const source = 'As long as you try, it works. This rope is as long as my arm.';
  const doc = tokenizeDocument(source);
  const phrases = doc.tokens
    .filter((t) => t.text === 'long')
    .map((t) =>
      preparePhrase(doc, {
        text: 'as long as',
        gap: { from: t.gi - 1, to: t.gi + 1, keep: [t.gi - 1, t.gi, t.gi + 1] },
      }),
    );
  let calls = 0;
  const ask = async ({ items }) => {
    calls++;
    return { items: items.map((i) => ({ w: i.w, zh: localPhraseSense(i.ctx) })) };
  };
  await Promise.all([resolvePhrases(phrases, ask), resolvePhrases(phrases, ask)]);
  assert.deepEqual(
    phrases.map((p) => p.zh),
    ['只要', '和…一样长'],
  );
  const sheet = { source, phrases: phrases.map(phraseSnapshot) };
  preparePhrases(sheet);
  await resolvePhrases(sheet.phrases, ask);
  assert.equal(calls, 2);
});

test('旧人工译文和请求期间的修改不被迟到的结果覆盖', async () => {
  const p = { text: 'take off', zh: '离地' };
  preparePhrase(tokenizeDocument('Planes take off.'), p);
  assert.equal(p.zh, '离地');
  p.contextSource = '';
  await resolvePhrases([p], async () => {
    p.zh = '起飞';
    p.contextSource = 'manual';
    return { items: [{ w: p.text, zh: '脱下' }] };
  });
  assert.equal(p.zh, '起飞');
});

test('原文以外的联想词不会进入原词语境请求', () => {
  const dict = createDict();
  const doc = tokenizeDocument('I work.', { dict });
  const original = { base: 'work', gis: [1] },
    relative = { base: 'worker', gis: [], via: { rel: 'f', from: 'work' } };
  const review = createReview({ dict, doc, selected: () => [original, relative] });
  assert.equal(review.rowFor(relative), null);
  assert.equal(review.local(relative), undefined);
  review.dispose();
});

test('字典对象只查自有属性，保留 Map 兼容性与词数', () => {
  for (const lemma of [{ ran: 'run' }, new Map([['ran', 'run']])]) {
    const d = createDict({ lemma });
    assert.equal(d.lemmaCount, 1);
    assert.equal(d.has('constructor'), false);
  }
});
