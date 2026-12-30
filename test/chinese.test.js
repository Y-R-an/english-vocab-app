import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeText, splitParagraphs, splitSentences, tokenizeDocument,
  classifySelection, sentenceAt, paragraphAt, trimRange,
} from '../src/chinese/text.js';
import { locateQuote, normalizeEvidence, contextAround } from '../src/chinese/locator.js';
import { normalizeAnalysis, toPublicAnalysis, AnalysisError } from '../src/chinese/schemas.js';
import { analyze, detect, validate, renderModel, manifest } from '../src/chinese/engine.js';

const SAMPLE = '庆历四年春，滕子京谪守巴陵郡。越明年，政通人和，百废具兴。\n\n予观夫巴陵胜状，在洞庭一湖。';

const sentences = (text) => {
  const out = [];
  for (const p of splitParagraphs(text)) {
    for (const s of splitSentences(text, p.start, p.end)) out.push(s.text);
  }
  return out;
};

test('normalizeText：统一换行与 NFC，不改内容', () => {
  assert.equal(normalizeText('a\r\nb\rc'), 'a\nb\nc');
  assert.equal(normalizeText(null), '');
  assert.equal(normalizeText('e\u0301'), 'é');
});

test('段落：空行分段，单换行不分段，偏移可切回原文', () => {
  const text = '第一段\n仍在第一段。\n\n第二段。\n\n\n第三段。';
  const ps = splitParagraphs(text);
  assert.equal(ps.length, 3);
  assert.equal(ps[0].text, '第一段\n仍在第一段。');
  assert.equal(ps[1].text, '第二段。');
  assert.equal(text.slice(ps[2].start, ps[2].end), '第三段。');
});

test('切句：中文句末、收尾引号、小数点和分号', () => {
  assert.deepEqual(sentences('版本 3.5 很稳。下一句。'), ['版本 3.5 很稳。', '下一句。']);
  assert.deepEqual(sentences('他说：“走吧。”然后离开。'), ['他说：“走吧。”', '然后离开。']);
  assert.deepEqual(sentences('他们来了；他们看见；他们离开。'), ['他们来了；他们看见；他们离开。']);
  assert.deepEqual(sentences('真的吗？！好。'), ['真的吗？！', '好。']);
});

test('token 偏移逐字对齐、不重叠、句子索引有效', () => {
  const doc = tokenizeDocument(SAMPLE);
  assert.equal(doc.stats.paragraphs, 2);
  assert.equal(doc.stats.sentences, 3);
  assert.ok(doc.tokens.length > 20);
  let prev = -1;
  for (const t of doc.tokens) {
    assert.equal(doc.text.slice(t.start, t.end), t.text, '偏移错位: ' + t.text);
    assert.ok(t.start >= prev, 'token 重叠/乱序: ' + t.text);
    assert.ok(t.end > t.start, '空 token');
    prev = t.end;
    assert.ok(Number.isInteger(t.sentence));
  }
  const p = paragraphAt(doc, doc.text.indexOf('予观'));
  assert.equal(p.index, 1);
  assert.equal(sentenceAt(doc, doc.text.indexOf('予观')).index, 0);
});

test('trimRange 去空白但保留内部换行', () => {
  const doc = tokenizeDocument('  甲\n乙  ');
  const r = trimRange(doc, 0, doc.text.length);
  assert.equal(r.text, '甲\n乙');
  assert.equal(doc.text.slice(r.start, r.end), r.text);
});

test('classifySelection：字、词、句、段落', () => {
  assert.equal(classifySelection('谪').kind, 'character');
  assert.equal(classifySelection('滕子京').kind, 'lexical');
  assert.equal(classifySelection('滕子京谪守巴陵郡。').kind, 'sentence');
  const para = classifySelection('甲'.repeat(141));
  assert.equal(para.scope, 'paragraph');
  const multiline = classifySelection('第一行\n第二行');
  assert.equal(multiline.scope, 'paragraph');
});

test('locateQuote：唯一、空白差异、找不到', () => {
  const src = '庆历四年春，滕子京谪守巴陵郡。';
  const one = locateQuote(src, '谪守');
  assert.equal(one.status, 'ok');
  assert.equal(one.match, 'exact');
  assert.equal(src.slice(one.start, one.end), '谪守');

  const spaced = locateQuote('滕子京谪守\n巴陵郡', '谪守 巴陵郡');
  assert.equal(spaced.status, 'ok');
  assert.equal(spaced.match, 'whitespace');

  assert.equal(locateQuote(src, '不存在的引文').status, 'not_found');
  assert.equal(locateQuote(src, '   ').status, 'not_found');
});

test('locateQuote：多处出现不猜，有上下文才消歧', () => {
  const src = '谪守巴陵郡。滕子京谪守巴陵郡。';
  const bare = locateQuote(src, '谪守');
  assert.equal(bare.status, 'ambiguous');
  assert.equal(bare.matches.length, 2);

  const hit = locateQuote(src, '谪守', { before: '滕子京', after: '巴陵郡' });
  assert.equal(hit.status, 'ok');
  assert.equal(hit.start, src.indexOf('谪守', 1));
});

test('normalizeEvidence：歧义/缺失丢弃并写 warning，重复去重', () => {
  const src = '谪守巴陵郡。滕子京谪守巴陵郡。';
  const r = normalizeEvidence([
    { quote: '谪守', note: '歧义' },
    { quote: '滕子京', note: '唯一' },
    { quote: '滕子京', note: '重复' },
    { quote: '没这句', note: '缺失' },
  ], { source: src });
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].quote, '滕子京');
  assert.equal(r.items[0].note, '唯一');
  assert.equal(r.warnings.length, 2);
  assert.match(r.warnings[0], /多次/);
  assert.match(r.warnings[1], /未在原文/);
});

test('contextAround：给出选中前后的上下文', () => {
  const src = '滕子京谪守巴陵郡';
  const c = contextAround(src, 3, 4, 2);
  assert.equal(c.before, '子京');
  assert.equal(c.after, '守巴');
});

test('normalizeAnalysis：规范化字段、标签去重、证据偏移', () => {
  const src = '滕子京谪守巴陵郡。';
  const start = src.indexOf('谪');
  const data = normalizeAnalysis({
    analysis: {
      title: '谪：贬官外放',
      reading: 'zhé',
      gloss: '降职外调。',
      tags: ['文言实词', '文言实词', '贬谪'],
      notes: { 词性: '动词', 语境: '滕子京被贬到巴陵郡。' },
      sections: { 辨析: '谪强调降职外调，仍有官职。' },
      examples: ['滕子京谪守巴陵郡。'],
      evidence: [{ quote: '谪', note: '原文' }],
      style: 'color:red',
    },
  }, { kind: 'character', source: src, quote: '谪', selection: { start, end: start + 1 } });
  assert.equal(data.schemaVersion, 2);
  assert.equal(data.kind, 'character');
  assert.deepEqual(data.tags, ['文言实词', '贬谪']);
  assert.equal(data.notes.length, 2);
  assert.equal(data.sections[0].heading, '辨析');
  assert.equal(data.evidence[0].start, start);
  assert.equal(src.slice(data.evidence[0].start, data.evidence[0].end), '谪');
  const pub = toPublicAnalysis(data);
  assert.equal('style' in pub, false);
  assert.equal(pub.title, '谪：贬官外放');
});

test('normalizeAnalysis：没有证据时用精确选区补一条', () => {
  const src = '滕子京谪守巴陵郡。';
  const start = src.indexOf('谪');
  const data = normalizeAnalysis({ gloss: '降职外调。', evidence: [] }, {
    kind: 'character', source: src, quote: '谪', selection: { start, end: start + 1 },
  });
  assert.equal(data.evidence.length, 1);
  assert.equal(data.evidence[0].start, start);
});

test('normalizeAnalysis：空内容抛 invalid_output', () => {
  assert.throws(() => normalizeAnalysis({}, { kind: 'lexical', source: '甲' }), (err) => {
    assert.ok(err instanceof AnalysisError);
    assert.equal(err.code, 'invalid_output');
    return true;
  });
});

test('engine manifest 与 detect', () => {
  assert.equal(manifest.engineId, 'chinese');
  assert.equal(manifest.subjectId, 'h_chinese');
  assert.equal(manifest.tasks.length, 5);
  assert.equal(detect('这是一段中文').matched, true);
  assert.equal(detect('plain english').matched, false);
  assert.equal(detect('  ').matched, false);
});

test('engine analyze：假 provider 返回结构化结果与提示词', async () => {
  const src = '滕子京谪守巴陵郡。';
  const start = src.indexOf('谪');
  let seen = null;
  const provider = {
    chat: async (messages, options) => {
      seen = { messages, options };
      return {
        content: JSON.stringify({
          title: '谪：贬官外放',
          reading: 'zhé',
          gloss: '降职外调。',
          tags: ['文言实词'],
          notes: [{ label: '词性', text: '动词' }],
          sections: [{ heading: '语境', text: '滕子京被贬到巴陵郡。' }],
          examples: [{ text: '滕子京谪守巴陵郡。', note: '贬官外放' }],
          evidence: [{ quote: '谪', note: '原文' }],
        }),
        usage: { prompt_tokens: 10, completion_tokens: 20 },
        model: 'fake-zh',
      };
    },
  };
  const result = await analyze({ text: src, start, end: start + 1, quote: '谪' }, { provider });
  assert.equal(result.engineId, 'chinese');
  assert.equal(result.taskId, 'chinese.character');
  assert.equal(result.promptVersion, 'zh-v1');
  assert.equal(result.structuredData.kind, 'character');
  assert.equal(result.structuredData.evidence[0].start, start);
  assert.equal(result.sourceRefs[0].quote, '谪');
  assert.equal(result.verificationStatus, 'unverified');
  assert.match(result.content, /# 谪：贬官外放/);
  assert.equal(seen.options.task, 'chinese.character');
  assert.equal(seen.options.maxTokens, 900);
  assert.match(seen.messages[1].content, /"selected":"谪"/);
  assert.match(seen.messages[1].content, /材料/);
});

test('engine analyze：无 provider、引用不唯一都给出明确错误码', async () => {
  await assert.rejects(
    analyze({ text: '滕子京谪守巴陵郡。', quote: '谪' }, {}),
    (err) => err.code === 'no_provider',
  );
  await assert.rejects(
    analyze({ text: '谪守巴陵郡。滕子京谪守巴陵郡。', quote: '谪守' }, { provider: { chat: async () => ({}) } }),
    (err) => err.code === 'ambiguous_quote',
  );
});

test('engine validate 与 renderModel', async () => {
  const src = '滕子京谪守巴陵郡。';
  const start = src.indexOf('谪');
  const provider = {
    chat: async () => ({
      content: JSON.stringify({
        title: '谪', gloss: '降职外调。', tags: ['实词'],
        notes: [{ label: '词性', text: '动词' }],
        evidence: [{ quote: '谪', note: '原文' }],
      }),
    }),
  };
  const result = await analyze({ text: src, start, end: start + 1, quote: '谪' }, { provider });
  assert.deepEqual(validate(result, { text: src }), { ok: true, warnings: [] });
  const bad = structuredClone(result);
  bad.structuredData.evidence[0].start = 0;
  const failed = validate(bad, { text: src });
  assert.equal(failed.ok, false);
  assert.match(failed.warnings[0], /偏移/);

  const model = renderModel(result);
  const types = model.blocks.map((b) => b.type);
  assert.ok(types.includes('heading'));
  assert.ok(types.includes('tags'));
  assert.ok(types.includes('keyValues'));
  assert.ok(types.includes('evidence'));
  assert.equal(model.blocks[0].text, '谪');
});
