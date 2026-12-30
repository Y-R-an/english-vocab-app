// 离线检查：不调用模型。判分使用预先列出的中文同义答案，逐项精确匹配。
import { readFileSync } from 'node:fs';
import { DEMO_TEXT } from '../public/demo-data.js';
import { createDict } from '../src/dict.js';
import { tokenizeDocument } from '../src/tokenizer.js';
import { analyzeSense, planBatch } from '../src/context-sense.js';
const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8');
const dict = createDict(Object.fromEntries(['gk','lemma','words'].map(k=>[k,JSON.parse(read('src/data/'+k+'.json'))])));
const natural = read('test/fixtures/sample.txt');
const docs = new Map();
const cases = [];
let stress=false, fresh=false;
for (const line of read('test/fixtures/sense-eval.txt').trim().split(/\r?\n/)) {
  if (line.startsWith('# New contexts')) fresh=true;
  if (line.startsWith('# Stress')) stress=true;
  if (line.startsWith('#') || !line) continue;
  const [sentence, word, gold] = line.split('|');
  if (!docs.has(sentence)) docs.set(sentence,tokenizeDocument(sentence==='%'?DEMO_TEXT:sentence==='@'?natural:sentence,{dict}));
  const doc = docs.get(sentence);
  const token = doc.tokens.find(t=>t.text===word);
  if (!token) throw Error(line);
  const row = analyzeSense(dict,doc,token.gi);
  const baseline = dict.senses(token.base,{pos:token.pos}).items[0];
  const correct = x => gold.split('/').includes(x);
  cases.push({set:fresh?'fresh':sentence==='%'?'demo':stress?'stress':sentence==='@'?'natural':'contrast',word,gold,row,baseline,
    baseHit:correct(baseline),hit:correct(row?.local?.text),available:row?.candidates.some(c=>correct(c.text)),
    offered:row?.candidates.slice(0,8).some(c=>correct(c.text))});
}
const articles=process.argv.includes('--articles');
if (articles || process.argv.includes('--prompts')) {
  // 整篇评估按页面顺序逐批处理，独立样例每 10 题一组。
  const prompts=[];
  for(const set of ['contrast','natural','stress','demo','fresh']) {
    const pending=cases.filter(c=>c.set===set && c.row && !c.row.local).map(c=>c.row);
    if (articles) {
      if (!['natural','demo'].includes(set)) continue;
      pending.sort((a,b)=>Number(!b.candidates.length)-Number(!a.candidates.length) || a.gi-b.gi);
    }
    while(pending.length) {
      const batch=planBatch(pending.splice(0,articles?12:10));
      prompts.push({set,count:batch.rows.length,messages:batch.messages});
    }
  }
  console.log(JSON.stringify(prompts));
} else {
  for (const set of ['contrast','natural','stress','demo','fresh','all']) {
    const arr=cases.filter(c=>set==='all'||c.set===set);
    const count=f=>arr.filter(f).length;
    console.log(set, {total:arr.length,baseline:count(c=>c.baseHit),high:count(c=>c.row?.local),
      highHits:count(c=>c.hit),highBaseline:count(c=>c.row?.local&&c.baseHit),
      fallbackHits:count(c=>c.row?.local?c.hit:c.baseHit),noCandidate:count(c=>!c.available),
      low:count(c=>c.row&&!c.row.local),missing:count(c=>c.row&&!c.row.candidates.length),lowTop8:count(c=>!c.row?.local&&c.offered),noRow:count(c=>!c.row)});
  }
  if (process.argv.includes('--details')) for(const c of cases) {
    console.log(c.set,c.word,c.gold,c.baseline,c.row?.reason,c.row?.local?.text||'-',c.hit?'✓':c.row?.local?'ERROR':c.available?'':'missing');
  }
}
