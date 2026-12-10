import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createDict, EXAMS, examLabel } from '../src/dict.js';
import { lemmatize } from '../src/lemmatize.js';
import { tokenizeDocument, extractWords } from '../src/tokenizer.js';

const load = async (f) => JSON.parse(await readFile(new URL('../src/data/' + f, import.meta.url), 'utf8'));

let dict;
test('词库文件可加载', async () => {
  const [gk, lemma, words] = await Promise.all([load('gk.json'), load('lemma.json'), load('words.json')]);
  dict = createDict({ gk, lemma, words });
  assert.ok(dict.wordCount > 3000, '高考词条应在 3000 条以上，实际 ' + dict.wordCount);
  assert.ok(dict.taggedCount > 17000, '带标签词应过一万七，实际 ' + dict.taggedCount);
  assert.ok(dict.lemmaCount > 100000, '形变条目应过十万，实际 ' + dict.lemmaCount);
});

test('词典形变：dissolved -> dissolve，emissions -> emission', () => {
  for (const [form, base] of [['dissolved', 'dissolve'], ['emissions', 'emission'], ['studies', 'study'], ['loops', 'loop']]) {
    const r = lemmatize(form, { sentenceInitial: false, dict });
    assert.equal(r.base, base, form + ' 的原形应为 ' + base + '，实际 ' + r.base);
  }
});

test('手写表优先于词典表：went -> go，better -> good', () => {
  assert.equal(lemmatize('went', { sentenceInitial: false, dict }).base, 'go');
  assert.equal(lemmatize('better', { sentenceInitial: false, dict }).base, 'good');
  assert.equal(lemmatize('children', { sentenceInitial: false, dict }).base, 'child');
});

test('覆盖表挡住不该词源化的词：media 不回到 medium', () => {
  assert.equal(lemmatize('media', { sentenceInitial: false, dict }).base, 'media');
});

test('释义与标签', () => {
  assert.match(dict.gloss('study', 40), /学习/);
  assert.equal(dict.tagShort('study').includes('高'), true, 'study 应有高考标签，实际 ' + dict.tagShort('study'));
  assert.equal(dict.lookup('zzzznotaword'), null);
});

test('考试标签：中考到专八都认得，按学段排序', () => {
  assert.equal(EXAMS.length, 10);
  assert.equal(examLabel('zk'), '中考');
  assert.equal(examLabel('tem8'), '专八');
  assert.equal(examLabel('gre'), 'GRE');
  assert.deepEqual(dict.tagsOf('abandon'), ['gk', 'cet4', 'cet6', 'ky', 'tem4', 'tem8', 'toefl', 'gre']);
  assert.deepEqual(dict.tagsOf('internship'), ['tem8']);
  assert.deepEqual(dict.tagsOf('moth'), ['tem4', 'tem8', 'toefl']);
  assert.deepEqual(dict.tagsOf('zzzznotaword'), []);
  assert.equal(dict.hasExam('abandon', 'cet6'), true);
  assert.equal(dict.hasExam('abandon', 'zk'), false);
  assert.equal(dict.hasExam('internship', 'tem8'), true);
  assert.equal(dict.tagShort('abandon'), '高四六研+', '超过 4 个标签时只留前四个，实际 ' + dict.tagShort('abandon'));
  assert.equal(dict.tagShort('internship'), '专八');
});

test('带词典分词后未定词性显著下降', () => {
  const text = 'Scientists have identified several feedback loops: melting ice reduces reflection, and thawing permafrost releases methane.';
  const before = tokenizeDocument(text).stats.unknownRatio;
  const after = tokenizeDocument(text, { dict }).stats.unknownRatio;
  assert.ok(after <= before, '带词典后未定比例不应上升：' + before + ' -> ' + after);
  const words = extractWords(tokenizeDocument(text, { dict }), { minCount: 1, contentOnly: true });
  assert.ok(words.some((w) => w.base === 'dissolve' || w.base === 'methane'), '词表应包含词典还原后的词条');
});
test('-ing/-ed 不落到残缺词条：closing 不是 clos，using 不是 us', () => {
  const cases = [['closing', 'close'], ['using', 'use'], ['trading', 'trade'], ['noting', 'note'], ['being', 'be'], ['studying', 'study']];
  for (const [form, want] of cases) {
    assert.equal(lemmatize(form, { sentenceInitial: false }).base, want, form + '（无词典）');
    assert.equal(lemmatize(form, { sentenceInitial: false, dict }).base, want, form + '（带词典）');
  }
});
test('义项拆分与英文词性简写', () => {
  const y = dict.senses('year');
  assert.equal(y.abbr, 'n.', 'year 的词性简写应为 n.，实际 ' + y.abbr);
  assert.ok(y.items.includes('年'), 'year 的义项应含「年」，实际 ' + JSON.stringify(y.items));
  assert.equal(y.shown.length, 2);
  assert.ok(y.more >= 1, 'year 应还有可选义项，实际 ' + y.more);

  const m = dict.senses('make', { pos: 'v' });
  assert.equal(m.abbr, 'vt.', 'make 的动词行应保留 vt.，实际 ' + m.abbr);
  assert.equal(m.shown.length, 2);
  assert.ok(m.items.includes('制造'));

  const l = dict.senses('live', { pos: 'adj' });
  assert.equal(l.abbr, 'a.', 'live 的形容词行是 a.，实际 ' + l.abbr);
  assert.equal(dict.posAbbr('adv'), 'adv.');
  assert.equal(dict.posAbbr('?'), '');
  assert.deepEqual(dict.senses('zzzznotaword').items, []);
});

test('词汇四档互斥：每词只落一档，四档都不空', async () => {
  const [gk, lemma, words, zipf] = await Promise.all([load('gk.json'), load('lemma.json'), load('words.json'), load('zipf.json')]);
  const d = createDict({ gk, lemma, words, zipf });
  assert.equal(d.zipfBand('know'), 'base', 'know（zipf 6.09）落在最常用的基础档');
  assert.equal(d.zipfBand('challenge'), 'low', 'challenge（zipf 4.87）落在初级档');
  assert.equal(d.zipfBand('hero'), 'mid', 'hero（zipf 4.67）落在中间一档');
  assert.equal(d.zipfBand('tale'), 'mid', 'tale（zipf 4.28）落在中间一档');
  assert.equal(d.zipfBand('resilience'), 'high', 'resilience（zipf 3.57）是最少见的档');
  assert.equal(d.zipfBand('prevail'), 'high');
  assert.equal(d.zipfBand('zzzznotaword'), 'high', '没收录的词不冒充基础');
  // 词条层的档位：不在高考词表里的算「考纲外」
  assert.equal(d.bandOf('know'), 'base');
  assert.equal(d.bandOf('resilience'), 'out', 'resilience 没有 gk 标签，算考纲外');
  assert.equal(d.bandOf('prevail'), 'out');
  assert.equal(d.bandOf('zzzznotaword'), 'out');
  const counts = { base: 0, low: 0, mid: 0, high: 0 };
  const seen = new Set();
  for (const e of gk) {
    const k = String(e.w).toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    counts[d.zipfBand(k)]++;
  }
  assert.ok(counts.base > 500 && counts.low > 500 && counts.mid > 1000 && counts.high > 1000, '四档都不该太空，实际 ' + JSON.stringify(counts));
  assert.equal(counts.base + counts.low + counts.mid + counts.high, seen.size, '每词只能落一档');
  assert.ok(Math.max(...Object.values(counts)) / Math.min(...Object.values(counts)) < 2.1, '四档规模别差太多，实际 ' + JSON.stringify(counts));
});

test('默认问法看 zipf：高频词中写英，低频认读词英写中', async () => {
  const zipf = await load('zipf.json');
  const d = createDict({ gk: await load('gk.json'), lemma: await load('lemma.json'), words: await load('words.json'), zipf });
  assert.ok(d.zipfOf('the') > 7, 'the 的 zipf 应在 7 以上，实际 ' + d.zipfOf('the'));
  assert.equal(d.zipfOf('zzzznotaword'), 0, '没收录的词返回 0');
  assert.equal(d.examDir('everyone'), 'c2e', 'everyone（zipf 5.46）给中文写英文');
  assert.equal(d.examDir('prevail'), 'e2c', 'prevail（zipf 3.54）给英文写中文');
  assert.equal(d.examDir('tale'), 'c2e', 'tale 带中考标签，仍在认读底线上，给中文写英文');
  assert.equal(d.examDir('resilience'), 'e2c', 'resilience（zipf 3.57）给英文写中文');
  // 没有 zipf 数据时退回 ECDICT 频次口径，也不能报错
  const old = createDict({ gk: await load('gk.json'), lemma: await load('lemma.json'), words: await load('words.json') });
  assert.equal(old.examDir('the'), 'c2e');
  assert.equal(old.examDir('zzzznotaword'), 'e2c');
});
