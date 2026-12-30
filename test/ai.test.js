import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseJsonLoose, normalizeGlosses, normalizeGrammar, segmentMarks, clauseClass, GRAMMAR_CATS,
  translateMessages, normalizeTranslations, alignMessages, normalizeAlign,
  phraseMessages, normalizePhrase, titleMessages, normalizeTitle,
  correctMessages, normalizeCorrection,
} from '../src/ai.js';

const SENT = 'People who generate tales of struggle and redemption from their own lives appear to have much better mental health.';

test('历史标题只留 8–16 个汉字，去掉序号、引号与句末标点', () => {
  assert.equal(normalizeTitle({ title: '1. 好故事如何塑造心理韧性。' }), '好故事如何塑造心理韧性');
  assert.equal(normalizeTitle({ title: '“诗歌与记忆”' }), '诗歌与记忆');
  assert.equal(normalizeTitle({ title: '   ' }), '');
  assert.equal(normalizeTitle({ title: '短' }), '');
  assert.equal(normalizeTitle({ title: '一'.repeat(30) }).length, 20);
  assert.equal(normalizeTitle(null), '');
});

test('titleMessages 把原文放进 user，并要求 JSON 标题', () => {
  const msgs = titleMessages('Everyone knows what makes a good story. ' + 'x'.repeat(2000));
  assert.equal(msgs.length, 2);
  assert.match(msgs[0].content, /8–16 个汉字/);
  const body = JSON.parse(msgs[1].content);
  assert.equal(body.text.length, 1600);
  assert.match(body.text, /^Everyone knows/);
});

test('文档纠错只收合理长度，保留换行，丢掉空改动', () => {
  const src = 'Everyone knows what makes a good story.\nOur hero starts their journey.';
  const obj = {
    text: 'Everyone knows what makes a good story.\nOur hero starts their journey.',
    changes: [{ from: 'good', to: 'good', why: '' }, { from: '', to: '', why: '空' }],
  };
  const fixed = normalizeCorrection(obj, src);
  assert.equal(fixed.text, src);
  assert.equal(fixed.changes.length, 1);
  assert.equal(normalizeCorrection({ text: '太短' }, src), null);
  assert.equal(normalizeCorrection({ text: 'x'.repeat(200) }, src), null);
  assert.equal(normalizeCorrection(null, src), null);
  const fenced = normalizeCorrection({ text: '```\n' + src + '\n```' }, src);
  assert.equal(fenced.text, src);
});

test('correctMessages 把原文放进 user，并要求 JSON 全文', () => {
  const msgs = correctMessages('x'.repeat(7000));
  assert.equal(msgs.length, 2);
  assert.match(msgs[0].content, /不要改写/);
  assert.equal(JSON.parse(msgs[1].content).text.length, 6000);
});

test('parseJsonLoose 能剥掉代码围栏和客套话', () => {
  assert.deepEqual(parseJsonLoose('{"a":1}'), { a: 1 });
  assert.deepEqual(parseJsonLoose('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJsonLoose('好的，结果如下：\n{"a":1}'), { a: 1 });
  assert.equal(parseJsonLoose('no json here'), null);
  assert.equal(parseJsonLoose(''), null);
});

test('normalizeGlosses 只收问过的词，去掉词性前缀，超长丢弃', () => {
  const asked = [{ w: 'resilience' }, { w: 'prevail' }];
  const obj = {
    items: [
      { w: 'Resilience', pos: 'n', zh: 'n. 恢复力；韧性' },
      { w: 'prevail', pos: 'V', zh: '盛行；占优势' },
      { w: 'unknown', pos: 'n', zh: '不该出现' },
      { w: 'resilience', pos: 'n', zh: '这'.repeat(41) },
    ],
  };
  const m = normalizeGlosses(obj, asked);
  assert.equal(m.get('resilience').zh, '恢复力；韧性');
  assert.equal(m.get('prevail').pos, 'v');
  assert.equal(m.has('unknown'), false);
});

test('normalizeGrammar 把片段落到正确区间', () => {
  const obj = {
    clauses: [{
      type: '定语从句',
      text: 'who generate tales of struggle and redemption from their own lives',
      marker: 'who',
      antecedent: 'People',
      explain: '修饰主语 People',
    }],
    main: { subj: 'People', verb: 'appear', obj: 'to have much better mental health' },
    note: '主干是 People appear to have …',
  };
  const g = normalizeGrammar(obj, SENT);
  assert.equal(g.clauses.length, 1);
  const c = g.clauses[0];
  assert.equal(c.type, '定语从句');
  assert.equal(c.cls, 'attr');
  assert.equal(SENT.slice(c.start, c.end), 'who generate tales of struggle and redemption from their own lives');
  assert.equal(SENT.slice(c.markerStart, c.markerEnd), 'who');
  assert.equal(SENT.slice(c.antecedentStart, c.antecedentEnd), 'People');
  assert.equal(g.main.verb, 'appear');
});

test('normalizeGrammar 丢掉对不上原文的片段与重叠从句', () => {
  const obj = {
    clauses: [
      { type: '定语从句', text: 'who generate tales', marker: 'who', antecedent: 'People' },
      { type: '宾语从句', text: 'generate tales of struggle', marker: 'that' },
      { type: '状语从句', text: '这句根本不在原文里', marker: 'if' },
    ],
  };
  const g = normalizeGrammar(obj, SENT);
  assert.equal(g.clauses.length, 1);
  assert.equal(g.dropped, 2);
});

test('先行词落在从句内部时不认', () => {
  const obj = { clauses: [{ type: '定语从句', text: 'who generate tales', marker: 'who', antecedent: 'tales' }] };
  const g = normalizeGrammar(obj, SENT);
  assert.equal(g.clauses[0].antecedent, '');
  assert.equal(g.clauses[0].antecedentStart, -1);
});

test('segmentMarks 把标记词拆出来，其余按从句/先行词/普通分段', () => {
  const g = normalizeGrammar({
    clauses: [{ type: '定语从句', text: 'who generate tales', marker: 'who', antecedent: 'People' }],
  }, SENT);
  const segs = segmentMarks(SENT, g);
  assert.equal(segs.map((s) => s.text).join(''), SENT);
  const mk = segs.find((s) => s.cls.includes('mk'));
  assert.equal(mk.text, 'who');
  const ant = segs.find((s) => s.cls === 'ant');
  assert.equal(ant.text, 'People');
  const cl = segs.find((s) => s.cls.includes('cl'));
  assert.equal(cl.text, ' generate tales');
});

test('未知从句类型降级为「其他」', () => {
  assert.equal(clauseClass('强调句'), 'other');
  assert.equal(clauseClass('定语从句'), 'attr');
});
test('normalizeGrammar 收从句之外的考点，中文大类也能归位', () => {
  const obj = {
    clauses: [{ type: '定语从句', text: 'who generate tales', marker: 'who', antecedent: 'People' }],
    points: [
      { cat: 'nonfinite', type: '不定式作表语', text: 'to have much better mental health', marker: 'to', explain: 'appear 是系动词' },
      { cat: '词法', type: '比较级', text: 'much better', marker: 'much', explain: 'much 修饰比较级' },
      { cat: 'tense', type: '这段不在原文里', text: '根本不存在' },
    ],
  };
  const g = normalizeGrammar(obj, SENT);
  assert.equal(g.points.length, 2);
  assert.equal(g.points[0].cat, 'nonfinite');
  assert.equal(g.points[0].cls, 'g-nonfinite');
  assert.equal(SENT.slice(g.points[0].start, g.points[0].end), 'to have much better mental health');
  assert.equal(SENT.slice(g.points[0].markerStart, g.points[0].markerEnd), 'to');
  assert.equal(g.points[1].cat, 'lexical', '「词法」这种中文大类要落回 key');
  assert.equal(g.dropped, 1);
  assert.equal(GRAMMAR_CATS.inversion, '倒装');
});

test('考点最多留 5 条，同区间同类去重，没给 cat 时按 type 猜', () => {
  const obj = {
    points: [
      { cat: 'nonfinite', type: '现在分词作状语', text: 'to have much better mental health' },
      { cat: 'nonfinite', type: '现在分词作状语', text: 'to have much better mental health' },
      { type: '主谓一致', text: 'People' },
      { cat: 'lexical', type: '冠词', text: 'the' },
      { cat: 'lexical', type: '介词', text: 'of' },
      { cat: 'lexical', type: '名词', text: 'tales' },
      { cat: 'lexical', type: '代词', text: 'their' },
      { cat: 'lexical', type: '连词', text: 'and' },
    ],
  };
  const g = normalizeGrammar(obj, SENT);
  assert.equal(g.points.length, 5, '上限 5 条');
  assert.equal(g.points.filter((p) => p.text === 'to have much better mental health').length, 1, '同区间同类去重');
  assert.equal(g.points.find((p) => p.type === '主谓一致').cat, 'agreement');
});

test('segmentMarks 里考点画在从句本体之上，考点标记词再压在考点之上', () => {
  const g = normalizeGrammar({
    clauses: [{ type: '定语从句', text: 'who generate tales', marker: 'who', antecedent: 'People' }],
    points: [{ cat: 'nonfinite', type: '现在分词作定语', text: 'tales of struggle', marker: 'of' }],
  }, SENT);
  const segs = segmentMarks(SENT, g);
  assert.equal(segs.map((s) => s.text).join(''), SENT);
  const pt = segs.find((s) => s.cls.startsWith('pt '));
  assert.equal(pt.text, 'tales ', '考点本体要盖住从句本体');
  assert.equal(pt.cls.includes('g-nonfinite'), true);
  const pm = segs.find((s) => s.cls.startsWith('pm '));
  assert.equal(pm.text, 'of', '考点标记词压在考点本体之上');
  assert.equal(pm.cls.includes('g-nonfinite'), true);
});

test('phraseMessages 把选区和词数发出去，normalizePhrase 校验头尾', () => {
  const msgs = phraseMessages('generate tales of struggle and redemption', 6);
  const body = JSON.parse(msgs[1].content);
  assert.equal(body.words, 6);
  assert.match(msgs[0].content, /ok:true/);

  assert.deepEqual(normalizePhrase({ ok: true, head: 2, tail: 2, zh: '创作…与救赎' }, 6), { head: 2, tail: 2, zh: '创作…与救赎' });
  assert.equal(normalizePhrase({ ok: false }, 6), null, '不认就是 null');
  assert.deepEqual(normalizePhrase({ ok: true, head: 1, tail: 1, zh: '和…一样' }, 3), { head: 1, tail: 1, zh: '和…一样' });
  assert.equal(normalizePhrase({ ok: true, head: 0, tail: 2 }, 6), null, '开头至少 1 个词');
  assert.equal(normalizePhrase({ ok: true, head: 2, tail: 5 }, 6), null, '尾超过 4 个词');
  assert.equal(normalizePhrase({ ok: true, head: 3, tail: 3 }, 6), null, '头尾之间没夹东西的按连续短语处理');
  assert.equal(normalizePhrase({ ok: true, head: 2, tail: 2 }, 4), null, '合起来超过选区');
});

test('normalizeTranslations 只收问过的句子，序号错位与空译丢掉', () => {
  const asked = ['A who b.', 'C who d.'];
  const m = normalizeTranslations({ items: [
    { i: 0, zh: '甲句译文。' },
    { i: 1, zh: '乙句译文。' },
    { i: 2, zh: '越界不要' },
    { i: 'x', zh: '序号不对不要' },
    { i: 0, zh: '   ' },
  ] }, asked);
  assert.equal(m.size, 2);
  assert.equal(m.get(0), '甲句译文。');
  assert.equal(m.get(1), '乙句译文。');
});

test('alignMessages 要完整译文 + 原样截取的 spans，不许自己造字', () => {
  const msgs = alignMessages(SENT, ['who', 'of']);
  const body = JSON.parse(msgs[1].content);
  assert.deepEqual(body.blanks.map((b) => b.i), [0, 1]);
  assert.equal(body.blanks[1].w, 'of');
  assert.match(msgs[0].content, /原样截取/);
  assert.match(msgs[0].content, /一个字都不能改/);
});

test('normalizeAlign：译文里的位置由程序算，对不上原文/重复/越界/重叠的 span 丢掉', () => {
  assert.equal(normalizeAlign({ zh: '甲乙', spans: [] }, 1), null, '一个 span 都没有');
  const ok = normalizeAlign({ zh: '我买的那本书在书桌上。', spans: [
    { i: 0, text: '那本' }, { i: 1, text: '在书桌上' },
  ] }, 2);
  assert.deepEqual(ok.spans.map((s) => [s.i, s.text, s.start, s.end]), [[0, '那本', 3, 5], [1, '在书桌上', 6, 10]]);
  assert.equal(ok.zh, '我买的那本书在书桌上。', '译文原样保留');
  assert.equal(normalizeAlign({ zh: '甲', spans: [{ i: 0, text: '不存在的字' }] }, 1), null, '胡编的 text 找不到');
  assert.deepEqual(
    normalizeAlign({ zh: '甲乙丙', spans: [{ i: 0, text: '甲' }, { i: 0, text: '乙' }] }, 2).spans.map((s) => s.i),
    [0], '同一编号只收一次',
  );
  assert.deepEqual(
    normalizeAlign({ zh: '甲乙丙', spans: [{ i: 0, text: '甲乙' }, { i: 1, text: '乙丙' }] }, 2).spans.map((s) => s.text),
    ['甲乙'], '重叠的只要前一段',
  );
  assert.equal(normalizeAlign({ zh: '甲', spans: [{ i: 2, text: '甲' }] }, 2), null, '越界编号丢掉');
  assert.deepEqual(
    normalizeAlign({ zh: '甲乙丙', spans: [{ i: 0, text: '甲' }, { i: 2, text: '乙' }] }, 2).spans.map((s) => s.i),
    [0], '越界的丢掉，其余照收',
  );
});

test('translateMessages 把句子带序号发出去', () => {
  const msgs = translateMessages(['One.', 'Two.']);
  const body = JSON.parse(msgs[1].content);
  assert.deepEqual(body.sentences.map((x) => x.i), [0, 1]);
  assert.equal(body.sentences[1].s, 'Two.');
});
