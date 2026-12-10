// 演示模式用的固定内容：不经过任何 AI 调用，页面只读这份数据。
// 选词台、考查页、清单页共用同一篇文章与同一套标注，保证演示前后一致。

export const DEMO_TEXT = [
  'Everyone knows what makes a good story. Our hero starts their journey as a flawed but relatable being with a personal goal. In scene after scene, they face challenges and setbacks that push them down new paths. By the end of the tale, they have prevailed and become a better person in the process. Just think of Jane Eyre, Luke Skywalker or Gilgamesh.',
  'We love these plots in the novels we read, the films we watch and the video games we play. But the principles of a good story offer much more than entertainment. Recent research shows that the narratives we tell ourselves about our lives can powerfully shape our resilience to stress. People who generate tales of struggle and redemption from their own lives appear to have much better mental health. You could describe this as the flawed hero effect.',
].join('\n\n');

// 词库没有的词，用预生成的释义补上；界面上会带 AI 标，但不是真的去请求模型。
export const DEMO_GLOSS = {
  relatable: { zh: '有共鸣的；可理解的', pos: 'adj' },
  redemption: { zh: '赎回；救赎', pos: 'n' },
  powerfully: { zh: '强有力地；有力量地', pos: 'adv' },
  'starts their journey': { zh: '踏上旅程', pos: '' },
};

export const DEMO_PHRASE = 'starts their journey';

export const DEMO_SENTENCE = 'People who generate tales of struggle and redemption from their own lives appear to have much better mental health.';

export const DEMO_TRANSLATION = '那些从自身经历中创作出奋斗与救赎故事的人，似乎心理健康状况要好得多。';

// 与 src/ai.js 的 normalizeGrammar 入参同形；落位由 normalizeGrammar 按原文查找，不手写下标。
export const DEMO_GRAMMAR = {
  clauses: [
    {
      type: '定语从句',
      text: 'who generate tales of struggle and redemption from their own lives',
      marker: 'who',
      antecedent: 'People',
      explain: '修饰主语 People，说明是哪一类人',
    },
  ],
  points: [
    {
      cat: 'nonfinite',
      type: '不定式作宾语',
      text: 'to have much better mental health',
      marker: 'to',
      explain: 'appear 后接不定式作宾语',
    },
  ],
  main: { subj: 'People', verb: 'appear', obj: 'to have much better mental health' },
  note: '定语从句 + 不定式作宾语',
};
