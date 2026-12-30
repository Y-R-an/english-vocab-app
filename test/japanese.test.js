import test from 'node:test';
import assert from 'node:assert/strict';

import { classifyRange, sentenceAt } from '../src/japanese/text.js';
import { clozeParts, examIssue, examSettings, referenceMeaning } from '../src/japanese/exam.js';
import { toHiragana, toRomaji, romajiForToken } from '../src/japanese/romaji.js';
import {
  JP_PROMPT_VERSION,
  messagesFor,
  normalizeJpAnalysis,
  analyze,
  correct,
} from '../src/japanese/ai.js';

test('toHiragana 把片假名转成平假名，长音符和汉字不动', () => {
  assert.equal(toHiragana('コーヒー'), 'こーひー');
  assert.equal(toHiragana('カタカナ'), 'かたかな');
  assert.equal(toHiragana('学校'), '学校');
  assert.equal(toHiragana(null), '');
});

test('toRomaji：长音、促音、拨音、拗音与助词读音', () => {
  assert.equal(toRomaji('こんにちは'), 'konnichiha');
  assert.equal(toRomaji('こんにちは', { particle: true }), 'konnichiwa');
  assert.equal(toRomaji('がっこう'), 'gakkou');
  assert.equal(toRomaji('しゃしん'), 'shashin');
  assert.equal(toRomaji('ちょっと'), 'chotto');
  assert.equal(toRomaji('きって'), 'kitte');
  assert.equal(toRomaji('コーヒー'), 'koohii');
  assert.equal(toRomaji('しんよう'), "shin'you");
  assert.equal(toRomaji('しんあい'), "shin'ai");
  assert.equal(toRomaji('とうきょう'), 'toukyou');
});

test('romajiForToken 对助词按实际读音转写', () => {
  assert.equal(romajiForToken({ reading: 'は', pos: '助詞' }), 'wa');
  assert.equal(romajiForToken({ reading: 'へ', pos: '助詞' }), 'e');
  assert.equal(romajiForToken({ reading: 'を', pos: '助詞' }), 'o');
  assert.equal(romajiForToken({ reading: 'わたし', pos: '名詞' }), 'watashi');
  assert.equal(romajiForToken(null), '');
});

const RANGE_DOC = {
  text: '昨日、友達と東京駅で会いました。一緒に映画を見ました。',
  sentences: [
    { start: 0, end: 16, text: '昨日、友達と東京駅で会いました。' },
    { start: 16, end: 27, text: '一緒に映画を見ました。' },
  ],
  tokens: [
    { kind: 'word', start: 0, end: 2 },
    { kind: 'word', start: 3, end: 5 },
    { kind: 'word', start: 5, end: 6 },
    { kind: 'word', start: 6, end: 8 },
    { kind: 'word', start: 8, end: 9 },
    { kind: 'word', start: 9, end: 10 },
    { kind: 'word', start: 10, end: 12 },
    { kind: 'word', start: 12, end: 14 },
    { kind: 'word', start: 14, end: 15 },
    { kind: 'punct', start: 15, end: 16 },
    { kind: 'word', start: 16, end: 18 },
    { kind: 'word', start: 18, end: 19 },
    { kind: 'word', start: 19, end: 21 },
    { kind: 'word', start: 21, end: 22 },
    { kind: 'word', start: 22, end: 23 },
    { kind: 'word', start: 23, end: 25 },
    { kind: 'word', start: 25, end: 26 },
    { kind: 'punct', start: 26, end: 27 },
  ],
};

test('classifyRange：不带句号的整句也归为句子', () => {
  const out = classifyRange(RANGE_DOC, 0, 15);
  assert.equal(out.kind, 'sentence');
  assert.equal(out.start, 0);
  assert.equal(out.end, 16);
  assert.equal(out.words.length, 9);
});

test('classifyRange：2–4 个词是短语，超过 4 个词回到句子', () => {
  const phrase = classifyRange(RANGE_DOC, 0, 6);
  assert.equal(phrase.kind, 'phrase');
  assert.equal(phrase.words.length, 3);

  const long = classifyRange(RANGE_DOC, 0, 10);
  assert.equal(long.kind, 'sentence');
  assert.equal(long.end, 16);
});

test('classifyRange：从词中间拖动会扩到整词', () => {
  const out = classifyRange(RANGE_DOC, 4, 7);
  assert.equal(out.kind, 'phrase');
  assert.equal(out.start, 3);
  assert.equal(out.end, 8);
  assert.equal(out.words.length, 3);
});

test('classifyRange：跨句只收开头一句，不粘下一句的前几个词', () => {
  const out = classifyRange(RANGE_DOC, 0, 18);
  assert.equal(out.kind, 'sentence');
  assert.equal(out.start, 0);
  assert.equal(out.end, 16);
  assert.equal(out.words.some((t) => t.start === 16), false);
});

test('相邻两句的交界归到下一句，恢复句子选区时不会退到上一句', () => {
  assert.equal(sentenceAt(RANGE_DOC, 16), RANGE_DOC.sentences[1]);
  const selected = classifyRange(RANGE_DOC, 16, 27);
  assert.deepEqual([selected.kind, selected.start, selected.end], ['sentence', 16, 27]);
});

test('句子挖空按原文位置区分重复词，保留标点与其他文字', () => {
  const pick = {
    kind: 's', start: 9, text: '猫、猫がいる。',
    words: [{ start: 9, end: 10 }, { start: 11, end: 12 }, { start: 12, end: 13 }, { start: 13, end: 15 }],
  };
  pick.exam = examSettings(pick, { direction: 'cloze', marks: [11, 11, 13, 99] });
  assert.deepEqual(pick.exam.marks, [11, 13]);
  assert.equal(examIssue(pick), '');
  assert.deepEqual(clozeParts(pick), [{ text: '猫、' }, { blank: true }, { text: 'が' }, { blank: true }, { text: '。' }]);
  pick.exam.marks = [];
  assert.equal(examIssue(pick), '请标记至少一个挖空词');
});

test('中译日要求中文提示，手填答案覆盖缓存释义和词典', () => {
  const pick = { kind: 'p', words: [], exam: { direction: 'zh-jp', meaning: '  ' } };
  assert.equal(examIssue(pick), '请填写中文提示');
  pick.referenceGloss = '本地释义';
  assert.equal(referenceMeaning(pick), '本地释义');
  pick.aiGloss = '语境义';
  assert.equal(referenceMeaning(pick), '语境义');
  pick.exam.meaning = ' 自填释义 ';
  assert.equal(referenceMeaning(pick), '自填释义');
  assert.equal(examIssue(pick), '');
  assert.equal(examSettings(pick, { direction: 'cloze' }).direction, 'jp-zh');
});

const QUOTE = '私は学校へ行きます。';
const LOCAL_TOKENS = [
  { surface: '私', reading: 'わたし', romaji: 'watashi', pos: '代詞', gloss: '' },
  { surface: '学校', reading: 'がっこう', romaji: 'gakkou', pos: '名詞', gloss: '' },
];

test('normalizeJpAnalysis：读音/罗马音以本地分词为准，AI 只补释义', () => {
  const out = normalizeJpAnalysis({
    title: '去学校',
    reading: 'わたしはがっこうへいきます。',
    romaji: '',
    gloss: '去学校',
    meaning: '我要去学校。',
    translation: '我去学校。',
    structure: [
      { part: '主语', jp: '私は', reading: 'わたしは' },
      { part: '补语', jp: '不存在', reading: 'そんざい' },
    ],
    points: [
      { type: '助词', text: '学校へ', explain: 'へ 表示方向' },
      { type: '假', text: '社', explain: '不在原文' },
    ],
    tokens: [
      { surface: '私', reading: 'あたし', romaji: 'atashi', gloss: '我' },
      { surface: '学校', reading: 'がっこ', romaji: 'gakko', gloss: '学校' },
    ],
  }, { kind: 'sentence', quote: QUOTE, context: '朝、私は学校へ行きます。', tokens: LOCAL_TOKENS });

  assert.equal(out.kind, 'sentence');
  assert.equal(out.quote, QUOTE);
  assert.equal(out.title, '去学校');
  assert.equal(out.reading, 'わたしはがっこうへいきます。');
  assert.ok(out.romaji.startsWith('watashiha'), out.romaji);
  assert.equal(out.points.length, 1);
  assert.equal(out.points[0].text, '学校へ');
  assert.equal(out.structure.length, 2);
  assert.equal(out.structure[0].exact, true);
  assert.equal(out.structure[1].exact, false);
  assert.ok(out.warnings.some((w) => w.includes('参考')));
  assert.equal(out.tokens.length, 2);
  assert.equal(out.tokens[0].reading, 'わたし');
  assert.equal(out.tokens[0].romaji, 'watashi');
  assert.equal(out.tokens[0].gloss, '我');
  assert.equal(out.tokens[1].gloss, '学校');
});

test('normalizeJpAnalysis：只有读音没有释义/译文时判 empty_output', () => {
  assert.throws(
    () => normalizeJpAnalysis({ reading: 'がっこう' }, { kind: 'word', quote: '学校', tokens: LOCAL_TOKENS }),
    (err) => err.code === 'empty_output',
  );
  assert.throws(
    () => normalizeJpAnalysis([], { kind: 'word', quote: '学校' }),
    (err) => err.code === 'invalid_output',
  );
});

test('messagesFor 带上 kind、quote、上下文与本地分词，要求 JSON', () => {
  const messages = messagesFor('word', { quote: '学校', context: '学校へ行く', tokens: LOCAL_TOKENS });
  assert.equal(messages[0].role, 'system');
  assert.match(messages[0].content, /只输出一个 JSON 对象/);
  assert.match(messages[0].content, /罗马音用 Hepburn/);
  const payload = JSON.parse(messages[1].content);
  assert.equal(payload.kind, 'word');
  assert.equal(payload.quote, '学校');
  assert.equal(payload.context, '学校へ行く');
  assert.equal(payload.tokens.length, 2);
  assert.equal(payload.tokens[1].reading, 'がっこう');
});

test('analyze：把任务名、上限和 promptVersion 传给 provider', async () => {
  const fake = {
    calls: [],
    async chat(messages, opts) {
      this.calls.push({ messages, opts });
      return {
        content: JSON.stringify({ gloss: '学校', tokens: [{ surface: '学校', gloss: '学校' }] }),
        usage: { total_tokens: 12 },
        model: 'fake-1',
      };
    },
  };
  const res = await analyze(
    { kind: 'word', quote: '学校', context: '学校へ行く', tokens: [LOCAL_TOKENS[1]] },
    { provider: fake },
  );
  assert.equal(fake.calls.length, 1);
  assert.equal(fake.calls[0].opts.task, 'jp-word');
  assert.equal(fake.calls[0].opts.maxTokens, 1500);
  assert.equal(fake.calls[0].opts.promptVersion, JP_PROMPT_VERSION);
  assert.equal(res.data.gloss, '学校');
  assert.equal(res.data.tokens[0].reading, 'がっこう');
  assert.equal(res.model, 'fake-1');
  assert.equal(res.usage.total_tokens, 12);
});

test('analyze：无 provider 与上游报错都有明确错误码', async () => {
  await assert.rejects(
    () => analyze({ kind: 'word', quote: '学校' }, {}),
    (err) => err.code === 'no_provider',
  );
  await assert.rejects(
    () => analyze({ kind: 'word', quote: '学校' }, {
      provider: { async chat() { return { ok: false, error: 'boom' }; } },
    }),
    (err) => err.code === 'upstream' && /boom/.test(err.message),
  );
});

test('correct：走 jp-correct，返回完整文本与改动', async () => {
  const fake = {
    calls: [],
    async chat(messages, opts) {
      this.calls.push({ messages, opts });
      return {
        content: JSON.stringify({
          text: '私は学校へ行きます。',
          changes: [{ from: 'は', to: 'わ', why: '助词读音' }],
        }),
        usage: { total_tokens: 8 },
      };
    },
  };
  const res = await correct('私は学校へ行きます。', { provider: fake });
  assert.equal(fake.calls[0].opts.task, 'jp-correct');
  assert.equal(fake.calls[0].opts.maxTokens, 2200);
  assert.equal(res.data.text, '私は学校へ行きます。');
  assert.equal(res.data.changes.length, 1);
  assert.equal(res.data.changes[0].why, '助词读音');
});
