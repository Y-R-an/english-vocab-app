import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  splitParagraphs, splitSentences, tokenizeDocument, extractWords, extractPhrases,
} from '../src/tokenizer.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const sample = fs.readFileSync(path.join(here, 'fixtures/sample.txt'), 'utf8');

const sentences = (text) => {
  const out = [];
  for (const p of splitParagraphs(text)) {
    for (const s of splitSentences(text, p.start, p.end)) out.push(s.text);
  }
  return out;
};

test('段落切分：空行分段落，单换行不分段', () => {
  const text = 'First line\nstill first.\n\nSecond paragraph.\n\n\nThird.';
  const ps = splitParagraphs(text);
  assert.equal(ps.length, 3);
  assert.equal(ps[1].text, 'Second paragraph.');
  assert.equal(text.slice(ps[2].start, ps[2].end), 'Third.');
});

test('句子切分：缩写、小数、省略号、引号', () => {
  assert.deepEqual(sentences('Mr. Smith went home. He slept well.'), [
    'Mr. Smith went home.', 'He slept well.',
  ]);
  assert.deepEqual(sentences('The U.S. economy grew 3.5 percent this year.'), [
    'The U.S. economy grew 3.5 percent this year.',
  ]);
  assert.deepEqual(sentences('He said, "Stop." Then he left.'), [
    'He said, "Stop."', 'Then he left.',
  ]);
  assert.deepEqual(sentences('It is short, e.g. 3 words. Next one.'), [
    'It is short, e.g. 3 words.', 'Next one.',
  ]);
  // 省略号后面接小写，视为同一句
  assert.deepEqual(sentences('"I am not sure…" she said quietly.'), [
    '"I am not sure…" she said quietly.',
  ]);
  // 分号不切句
  assert.deepEqual(sentences('They came; they saw; they left.'), [
    'They came; they saw; they left.',
  ]);
});

test('token 偏移与原文逐字对齐', () => {
  const doc = tokenizeDocument(sample);
  assert.ok(doc.tokens.length > 100);
  for (const t of doc.tokens) {
    assert.equal(sample.slice(t.start, t.end), t.text, '偏移错位: ' + t.text);
  }
});

test('token 顺序不乱、不重叠、不越界', () => {
  const doc = tokenizeDocument(sample);
  let prevEnd = -1;
  for (const t of doc.tokens) {
    assert.ok(t.start >= prevEnd, 'token 重叠/乱序: ' + t.text);
    assert.ok(t.end > t.start, '空 token');
    prevEnd = t.end;
  }
});

test('句子边界完整覆盖段落', () => {
  const doc = tokenizeDocument(sample);
  for (const p of doc.paragraphs) {
    const ss = p.sentences;
    assert.equal(ss[0].start, p.start);
    assert.equal(ss[ss.length - 1].end, p.end);
    for (let i = 1; i < ss.length; i++) {
      assert.ok(ss[i].start >= ss[i - 1].end, '句子重叠');
      assert.ok(ss[i].start > ss[i - 1].start, '句子未前进');
    }
    for (const s of ss) {
      for (const t of s.tokens) {
        assert.ok(t.start >= s.start && t.end <= s.end, 'token 越出句子');
      }
    }
  }
});

test('空白字符不被当作 token，但也一个都不丢', () => {
  const doc = tokenizeDocument(sample);
  // 把 token 与空白拼回去，应与原文完全一致
  let rebuilt = '';
  let cursor = 0;
  for (const t of doc.tokens) {
    rebuilt += sample.slice(cursor, t.start);
    rebuilt += t.text;
    cursor = t.end;
  }
  rebuilt += sample.slice(cursor);
  assert.equal(rebuilt, sample);
});

test('词频聚合：词形归并到同一 base', () => {
  const doc = tokenizeDocument('Students study. One student studied, and another student is studying.');
  const list = extractWords(doc);
  const student = list.find((w) => w.base === 'student');
  assert.ok(student, '应合并出 student');
  assert.equal(student.count, 3);
  assert.deepEqual(Object.keys(student.surfaces).sort(), ['Students', 'student']);
  const study = list.find((w) => w.base === 'study');
  assert.ok(study.count >= 3, 'study 应至少出现 3 次，实际 ' + study.count);
});

test('短语候选：抓得到动宾与形名搭配', () => {
  const text = 'The team took part in the study of climate change. Climate change is real. '
    + 'They took part again, and the climate change report was clear.';
  const doc = tokenizeDocument(text);
  const phrases = extractPhrases(doc, { minCount: 2 });
  const texts = phrases.map((p) => p.text);
  assert.ok(texts.includes('climate change'), '缺 climate change: ' + texts.join(' | '));
});

test('统计口径自洽', () => {
  const doc = tokenizeDocument(sample);
  const words = doc.tokens.filter((t) => t.kind === 'word');
  assert.equal(doc.stats.words, words.length);
  assert.equal(doc.stats.tokens, doc.tokens.length);
  assert.equal(
    doc.stats.sentences,
    doc.paragraphs.reduce((a, p) => a + p.sentences.length, 0),
  );
});
