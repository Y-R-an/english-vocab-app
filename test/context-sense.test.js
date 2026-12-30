import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDict } from '../src/dict.js';
import { tokenizeDocument } from '../src/tokenizer.js';
import { analyzeSense, planBatch, promote, resolveChoice, readAnswers, directMessages } from '../src/context-sense.js';

const dict=createDict(Object.fromEntries(['gk','lemma','words'].map(k=>
  [k,JSON.parse(readFileSync(new URL('../src/data/'+k+'.json',import.meta.url),'utf8'))])));
function rows(text,word) {
  const doc=tokenizeDocument(text,{dict});
  return doc.tokens.filter(t=>t.text===word).map(t=>analyzeSense(dict,doc,t.gi));
}

test('picked occurrence determines sense and original candidates stay intact',()=>{
  const [a,b]=rows('We run every morning. We run a company.','run');
  assert.equal(a.local.text,'跑步');
  assert.equal(b.local.text,'经营');
  const result=promote(b.local,'local');
  assert.equal(result.items[0],'经营');
  assert.deepEqual(new Set(result.items),new Set(b.local.items));
  assert.equal(rows('Please book a room.','book')[0].local.text,'预订');
});

test('conflicting cues and misleading neighbours defer to review',()=>{
  for(const [sentence,word] of [
    ['We run past the shop.','run'],['The book on the table is mine.','book'],
    ['He can play the piano recording again.','play'],['Switch on the light blue button.','light'],
    ['He turned right around.','right']
  ]) assert.equal(rows(sentence,word)[0].local,null,sentence);
});

test('shared context is sent once and answers must match each row',()=>{
  const pair=rows('The bank was near another bank.','bank');
  const batch=planBatch(pair);
  assert.equal(batch.rows.length,2);
  const data=batch.messages[1].content;
  assert.equal(data.split('another').length,2);
  assert.match(data,/bank#1:/);
  assert.match(data,/bank#2:/);
  assert.deepEqual(readAnswers('{"a":[0,1]}',pair),[null,1]);
  for(const invalid of ['bad','{"a":[1]}','{"a":[1,9]}','{"a":["bad",1]}','{"a":[-1,0]}'])
    assert.ok(readAnswers(invalid,pair).includes(null));
});

test('all low confidence words are batched even for long articles',()=>{
  const [high]=rows('Please book a room.','book');
  const [low]=rows('They stopped at the bank.','bank');
  const pending=Array.from({length:50},(_,gi)=>({...low,gi}));
  const counts=[];
  while(pending.length) {
    const batch=planBatch([high,...pending]);
    assert.ok(batch.rows.length && !batch.rows.includes(high));
    counts.push(batch.rows.length);
    pending.splice(0,batch.rows.length);
  }
  assert.deepEqual(counts,[12,12,12,12,2]);
});

test('dictionary entries with plural or missing labels participate in review',()=>{
  const [data]=rows('They analyzed the data.','data');
  assert.equal(data.local.text,'数据');
  assert.deepEqual(promote(data.local,'local').items,['数据','资料']);
  const simple=createDict({gk:[],lemma:{},words:{bank:{p:'n',g:'银行; 岸'}}});
  const doc=tokenizeDocument('The river bank was wet.',{dict:simple});
  const token=doc.tokens.find(t=>t.text==='bank');
  assert.equal(analyzeSense(simple,doc,token.gi).local.text,'岸');
});

test('known alternatives move ahead of default gloss based on the selected sentence',()=>{
  for(const [sentence,word,expected] of [
    ['He rubbed his temples.','temples','太阳穴'],
    ['Interest on the loan increased.','Interest','利息'],
    ['She took an interest in art.','interest','兴趣'],
    ['We watched a film.','film','电影'],
    ['They play video games.','games','游戏'],
    ['It sounds familiar.','sounds','听起来']
  ]) {
    const [row]=rows(sentence,word);
    assert.equal(row.local?.text,expected,sentence);
    assert.equal(promote(row.local,'local').items[0],expected);
  }
});

test('descriptions of physical features use contextual senses without a model',()=>{
  const text='The kind of beauty described as “handsome” or “delicate.” His face was small, with a pointed chin and a jawline so sharp it looked as if it had been carved with a knife. His skin was so pale it seemed to glow, and even the two faint blue veins beneath his temples were visible. His eyebrows were naturally thick and untrimmed.';
  const expected={handsome:'英俊的',delicate:'精致的',chin:'下巴',jawline:'下颌线',
    carved:'雕刻',pale:'苍白的',faint:'隐约的',veins:'静脉',temples:'太阳穴',
    visible:'看得见的',eyebrows:'眉毛',untrimmed:'未修剪的'};
  const selected=Object.entries(expected).map(([word,meaning])=>{
    const [row]=rows(text,word);
    assert.equal(row.local?.text,meaning,word);
    if(word==='faint') assert.equal(row.local.pos,'adj');
    return row;
  });
  assert.equal(planBatch(selected).rows.length,0);
  assert.equal(rows('They face a delicate situation.','delicate')[0].local.text,'微妙的');
  assert.equal(rows('We heard a faint sound.','faint')[0].local.text,'微弱的');
});

test('one batch accepts choices, missing senses, new words and abstentions',()=>{
  const [bright]=rows('A bright future awaits.','bright');
  const [unknown]=rows('They found glimmerstone.','glimmerstone');
  assert.equal(unknown.reason,'missing');
  const batch=planBatch([bright,unknown]);
  assert.equal(batch.rows.length,2);
  const answers=readAnswers('{"a":["adj:光明的","n:微光石"]}',batch.rows);
  const gloss=promote(resolveChoice(answers[0],bright),'ai');
  assert.equal(gloss.items[0],'光明的');
  assert.ok(gloss.items.includes('明亮的'));
  assert.deepEqual(promote(resolveChoice(answers[1],unknown),'ai').items,['微光石']);
  assert.deepEqual(readAnswers('{"a":[1,0]}',batch.rows),[1,null]);
  for(const answer of [1,'n:','adj:<div>','n:'+'太长'.repeat(7),'invalid:名词'])
    assert.deepEqual(readAnswers(JSON.stringify({a:[answer]}),[unknown]),[null]);
});

test('missing or invalid answers are retried without losing valid neighbours',()=>{
  const pair=rows('The bank was near another bank.','bank');
  assert.deepEqual(readAnswers('{"a":[0,1]}',pair),[null,1]);
  assert.deepEqual(readAnswers('{"a":["n：河岸",99]}',pair),['n：河岸',null]);
  assert.deepEqual(readAnswers('{"a":[2]}',pair),[null,null]);
  assert.deepEqual(readAnswers('unknown',pair),[null,null]);
  assert.match(directMessages([pair[1]])[1].content,/another \[bank\]/);
});

test('common model answer formats are accepted without losing valid neighbours',()=>{
  const [bright]=rows('A bright future awaits.','bright');
  const [unknown]=rows('They found glimmerstone.','glimmerstone');
  assert.equal(resolveChoice('adj.光明的',bright)?.text,'光明的');
  assert.equal(resolveChoice('形容词：光明的；明亮的',bright)?.text,'光明的');
  assert.equal(resolveChoice('明亮的',bright)?.text,'明亮的');
  assert.equal(resolveChoice('adj 光明的',bright)?.text,'光明的');
  assert.equal(resolveChoice('adj：微光石的',unknown)?.text,'微光石的');
  assert.equal(resolveChoice({pos:'n',text:'微光石'},unknown)?.text,'微光石');
  assert.equal(resolveChoice({index:1},bright)?.text,bright.candidates[0].text);
  assert.equal(resolveChoice('1',bright)?.text,bright.candidates[0].text);
  assert.equal(resolveChoice('adj:光明的',bright)?.abbr,'adj.');
  for(const answer of ['adj：<div>','adj：','<div>','0','9',{},'n:a']) assert.equal(resolveChoice(answer,unknown),null,String(answer));
  const pair=rows('The bank was near another bank.','bank');
  assert.deepEqual(readAnswers('```json\n{"a":["1. 岸","2. 银行"]}\n```',pair),['1. 岸','2. 银行']);
  assert.deepEqual(readAnswers('{"answers":[[0,"银行"],[1,"河岸"]]}',pair),['银行','河岸']);
  assert.deepEqual(readAnswers('{"a":[[0,"银行"],[2,"河岸"]]}',pair),['银行',null]);
  assert.deepEqual(readAnswers('{"a":{"1":"银行","2":"河岸"}}',pair),['银行','河岸']);
  assert.deepEqual(readAnswers('{"a":{"0":"银行","1":"河岸"}}',pair),['银行','河岸']);
  assert.deepEqual(readAnswers('{"a":["银行"]}',pair),[null,null]);
});
