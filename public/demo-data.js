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

// Editable samples use the same payload format as an imported selection.
export const greetingText = 'I hope you’re having a lovely day.\nTake a moment to explore a new idea.\nTo get started, click the pencil icon and paste your text.';
export const storyText = `Mira had a habit of copying beautiful English sentences into a blue notebook. She loved the sound of a well-turned phrase, but by Friday she could rarely remember why she had underlined it. One rainy evening, she opened Folio and pasted a passage from a story she was reading on the train.

The first word she chose was “bank.” In the story, a boy had fallen asleep on the bank of a river. Folio put the riverbank meaning first. That small detail made her smile. For once, she could keep following the boy down the river instead of losing her place in a dictionary.

A little farther on, the water was as smooth as glass. Mira dragged across the comparison and left out the word in the middle. Now she had a pattern she could use again. She tried it out loud. “The train is as quiet as a library.” A suitcase fell over in the aisle, and she laughed.

At home, Mira chose a handful of words for the next morning. She kept the meanings she needed, marked three words in a sentence and added a question of her own. As she worked, soft bands of color moved across the page. She liked the way the colors changed as her collection grew.

Before breakfast, she printed two sheets. On the first, a fine line showed her what to review. On the second, the answers were missing and the words came in a different order. She put the first sheet under a book and picked up a pencil.

On Friday, Mira opened her blue notebook again. This time she wrote a sentence of her own. “The river was as pale as the morning sky.” What she liked most about Folio was how easily a line from someone else’s story had found its way into hers.`;

export function sampleArticle(long = false) {
  const words = long ? [
    ['habit','n','习惯'],['passage','n','文章片段'],['bank','n','河岸'],['smooth','adj','平滑的'],
    ['comparison','n','比较'],['aisle','n','过道'],['collection','n','收集的词句'],['review','v','复习'],
    ['pale','adj','淡色的'],['easily','adv','轻易地']
  ] : [['lovely','adj','美好的'],['explore','v','探索'],['idea','n','想法']];
  const phrases = long ? [['instead of','而不是'],['out loud','出声地'],['a handful of','少量的'],['in a different order','按不同的顺序']]
    : [['Take a moment','花点时间'],['get started','开始']];
  const sentences = long ? [
    ['She liked the way the colors changed as her collection grew.','她喜欢色彩随着收藏的增加而变化的样子。',
      {clauses:[{text:'as her collection grew',type:'状语从句',marker:'as',explain:'as 引导时间状语从句，表示两种变化同时发生。'}],main:{subj:'She',verb:'liked',obj:'the way'}}],
    ['The river was as pale as the morning sky.','河水的颜色和清晨的天空一样淡。',
      {points:[{text:'as pale as',cat:'pattern',type:'同级比较',explain:'as 与 as 之间用形容词原级，比较河水和晨空的颜色。'}]}]
  ] : [['I hope you’re having a lovely day.','希望你今天过得愉快。',{
    clauses:[{text:'you’re having a lovely day',type:'宾语从句',explain:'hope 后接宾语从句，省略了连接词 that。'}],
    points:[{text:'you’re having',cat:'tense',type:'现在进行时',explain:'you’re 是 you are 的缩写。这里用现在进行时表达此刻正在经历的感受。'}],
    main:{subj:'I',verb:'hope',obj:'you’re having a lovely day'}
  }]];
  return {
    source:long ? storyText : greetingText,
    words:words.map(([base,pos,zh])=>({base,pos,abbr:pos+'.',items:[zh],contextSource:'manual'})),
    phrases:phrases.map(([text,zh])=>({text,zh,contextSource:'manual'})),
    sentences:sentences.map(([text,zh,grammar])=>({text,zh,grammar,contextSource:'manual'}))
  };
}
