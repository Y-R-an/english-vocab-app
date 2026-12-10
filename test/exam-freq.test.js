import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const load = async (f) => JSON.parse(await readFile(new URL('../src/data/' + f, import.meta.url), 'utf8'));
let data;
test('真题词频表可加载', async () => {
  data = await load('exam-freq.json');
  assert.equal(data.meta.v, 1);
  assert.equal(data.meta.source.name, 'rainewhk/gaokao');
  assert.deepEqual(data.meta.sections, ['阅读理解', '完形填空']);
  assert.equal(data.meta.years.from, 2010);
  assert.equal(data.meta.years.to, 2024);
  assert.ok(data.meta.passages > 150, '正文篇数应过 150，实际 ' + data.meta.passages);
  assert.ok(data.meta.tokens > 40000, '词次应过四万，实际 ' + data.meta.tokens);
  assert.ok(Object.keys(data.words).length > 4000, '不同词应过四千');
});

test('词频总和与元数据一致', () => {
  const sum = Object.values(data.words).reduce((s, e) => s + e.count, 0);
  assert.equal(sum, data.meta.tokens);
  assert.equal(Object.keys(data.words).length, data.meta.unique);
  const yearSum = Object.values(data.meta.yearTokens).reduce((s, n) => s + n, 0);
  assert.equal(yearSum, data.meta.tokens, '各年 token 相加应等于 tokens');
});

test('每条都有次数、篇数、年份、形式，且年份和等于次数', () => {
  const entries = Object.entries(data.words);
  for (const [w, e] of entries.slice(0, 200)) {
    assert.ok(e.count > 0, w + ' count');
    assert.ok(e.passages > 0 && e.passages <= e.count, w + ' passages');
    assert.ok(e.first >= 2010 && e.last <= 2024 && e.first <= e.last, w + ' range');
    const ysum = Object.values(e.years).reduce((s, n) => s + n, 0);
    assert.equal(ysum, e.count, w + ' 年份和');
    assert.ok(Object.keys(e.forms).length > 0, w + ' forms');
    assert.ok(!/[\u3400-\u9fff]/.test(w), w + ' 不应含中文');
  }
});

test('常见词与词形还原口径', () => {
  assert.ok(data.words.the.count > 2000);
  assert.ok(data.words.people.count > 100);
  assert.ok(data.words.more.count > 100);
  assert.equal(data.words.many.forms.many, data.words.many.count);
  assert.equal(data.words.story.forms.stories + data.words.story.forms.story, data.words.story.count);
  assert.equal(data.words.be.forms.is > 0, true);
  assert.equal(data.words.be.forms.are > 0, true);
});

test('保留词不被错误合并', () => {
  for (const [w, wrong] of [['people', 'person'], ['more', 'many'], ['most', 'many'], ['better', 'good']]) {
    assert.ok(data.words[w], '应有 ' + w);
    assert.equal(data.words[w].forms[wrong], undefined, w + ' 不应含 ' + wrong + ' 的形式');
  }
});
