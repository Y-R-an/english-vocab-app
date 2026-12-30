import test from 'node:test';
import assert from 'node:assert/strict';
import { createDict } from '../src/dict.js';
import { tokenizeDocument } from '../src/tokenizer.js';
import { createReview } from '../public/context-review.js';

function fixture(n=14) {
  const names = Array.from({length:n},(_,i)=>'zq'+String.fromCharCode(97+i));
  const dict = createDict({gk:[],lemma:{},words:{}});
  const doc = tokenizeDocument(names.join(' ')+'.',{dict});
  const selected = names.map((name,i)=>({base:name,gis:[i]}));
  return {doc,dict,selected};
}
function wordsOf(messages) {
  if (messages[0].content.startsWith('按语境选义')) {
    return messages[1].content.split('\n').filter(line=>/^[a-z]+(?:#\d+)?:/.test(line)).map(line=>line.split(':')[0].replace(/#.*/,''));
  }
  return JSON.parse(messages[1].content).map(([word])=>word);
}
function answerFor(messages, make) {
  const words = wordsOf(messages);
  return {content: JSON.stringify({a: words.map((word,i)=>make(word,i,words))})};
}
function setup(options, n=14) {
  const {doc,dict,selected} = fixture(n);
  const notices = [];
  let changes = 0;
  const review = createReview({
    doc,dict,selected:()=>selected,available:()=>true,changed:()=>{changes++;},
    notify:message=>notices.push(message),
    wait:async()=>{},
    retryDelays:[1,1],
    autoRetryDelays:[],
    ...options,
  });
  return {review,selected,notices,changes:()=>changes};
}

test('review keeps requesting every batch with a large single-answer limit',async()=>{
  const calls = [];
  const {review,selected,notices} = setup({async complete(messages,maxTokens){
    calls.push({maxTokens,count:wordsOf(messages).length});
    return answerFor(messages,()=> 'n:测试义');
  }});
  await review.flush();
  assert.deepEqual(calls.map(call=>call.count),[12,2]);
  assert.ok(calls.every(call=>call.maxTokens===4000));
  assert.equal(selected.every(w=>w.contextSense?.source==='ai'),true);
  assert.equal(selected.every(w=>w.contextSense.items[0]==='测试义'),true);
  assert.deepEqual(notices,[]);
  review.dispose();
});

test('transient rate limits retry and recover; auth failures do not loop',async()=>{
  let attempts = 0;
  const transient = setup({retryDelays:[1,1], async complete(messages){
    attempts++;
    if (attempts < 3) throw new Error('服务商限流（429），等一会儿再试');
    return answerFor(messages,()=> 'n:重试义');
  }},1);
  await transient.review.flush();
  assert.equal(attempts,3);
  assert.equal(transient.selected[0].contextSense?.source,'ai');
  transient.review.dispose();

  let fatalAttempts = 0;
  const fatal = setup({retryDelays:[1,1,1], async complete(){
    fatalAttempts++;
    throw new Error('API Key 被拒绝（401），检查 Key 或模型权限');
  }},1);
  await fatal.review.flush();
  assert.equal(fatalAttempts,1);
  assert.equal(fatal.selected[0].contextSense,undefined);
  assert.match(fatal.notices.at(-1),/语境复核未完成/);
  fatal.review.dispose();
});

test('partial answers are filled by direct retry and a bad word never blocks later batches',async()=>{
  const calls = [];
  const {review,selected,notices} = setup({async complete(messages,maxTokens){
    const words = wordsOf(messages);
    const direct = messages[0].content.startsWith('逐项给出');
    calls.push({words,direct,maxTokens});
    if (!direct) return answerFor(messages,(word,i,list)=>list.length===12 && i===1 ? null : 'n:批量义');
    if (words.length===1) return {content: JSON.stringify({a:[null]})};
    return answerFor(messages,()=> 'n:补查义');
  }});
  await review.flush();
  assert.deepEqual(calls.filter(call=>!call.direct).map(call=>call.words.length),[12,2]);
  assert.ok(calls.some(call=>call.direct && call.words.length===1 && call.words[0]===selected[1].base));
  assert.ok(calls.filter(call=>call.direct).every(call=>call.maxTokens===1200));
  assert.equal(selected.filter((w,i)=>i!==1).every(w=>w.contextSense?.source==='ai'),true);
  assert.equal(selected[1].contextSense,undefined);
  assert.match(notices.at(-1),/仍有语境义待确认/);
  review.dispose();
});

test('missing senses in a multi-word direct group are then checked one word at a time',async()=>{
  const calls = [];
  const {review,selected} = setup({async complete(messages,maxTokens){
    const words = wordsOf(messages);
    const direct = messages[0].content.startsWith('逐项给出');
    calls.push({words,direct,maxTokens});
    if (!direct) return answerFor(messages,()=> null);
    if (words.length>1) return answerFor(messages,(word,i)=>i===0 ? 'n:对' : null);
    return answerFor(messages,()=> 'n:单词义');
  }},3);
  await review.flush();
  const directCalls = calls.filter(call=>call.direct);
  assert.deepEqual(directCalls.map(call=>call.words.length),[3,1,1]);
  assert.equal(selected.every(w=>w.contextSense?.source==='ai'),true);
  assert.equal(selected[1].contextSense.items[0],'单词义');
  review.dispose();
});

test('automatic retry resumes after the first pass is stopped by a transient error',async()=>{
  let attempts = 0;
  const {review,selected} = setup({
    retryDelays:[],
    autoRetryDelays:[5],
    async complete(messages){
      attempts++;
      if (attempts===1) throw new Error('服务商限流（429），等一会儿再试');
      return answerFor(messages,()=> 'n:恢复义');
    },
  },1);
  await review.flush();
  assert.equal(selected[0].contextSense,undefined);
  for (let i=0;i<80 && !selected[0].contextSense;i++) await new Promise(r=>setTimeout(r,5));
  assert.equal(attempts,2);
  assert.equal(selected[0].contextSense?.items[0],'恢复义');
  review.dispose();
});

test('a rejected batch does not strand later words; manual retry only sends unresolved rows',async t=>{
  const groups=[];
  const {review,selected}=setup({async complete(messages){
    groups.push(wordsOf(messages).length);
    if(groups.length===1) throw Error('422 input failed');
    return answerFor(messages,()=> 'n:已确认');
  }});
  t.after(()=>review.dispose());
  await review.flush();
  assert.deepEqual(groups,[12,2]);
  assert.ok(selected.slice(12).every(w=>w.contextSense));
  await review.flush(true);
  assert.deepEqual(groups,[12,2,12]);
  assert.ok(selected.every(w=>w.contextSense));
});

test('a failed direct group or individual word does not stop its neighbours',async t=>{
  const {review,selected}=setup({async complete(messages,tokens){
    const words=wordsOf(messages);
    if(tokens===4000) return answerFor(messages,()=>null);
    if(words[0]==='zqa' || (words.length===1 && words[0]==='zqe')) throw Error('HTTP 422');
    return answerFor(messages,word=>['zqe','zqf'].includes(word) && words.length>1 ? null : 'n:确认');
  }});
  t.after(()=>review.dispose());
  await review.flush();
  assert.deepEqual(selected.filter(w=>!w.contextSense).map(w=>w.base),['zqa','zqb','zqc','zqd','zqe']);
});

test('three automatic rounds remain bounded even when a later batch succeeds',async t=>{
  const calls=[];
  const {review,selected}=setup({retryDelays:[],autoRetryDelays:[1,1,1],async complete(messages){
    const words=wordsOf(messages);
    calls.push(words.length);
    if(words.includes('zqa')) throw Error('HTTP 503');
    return answerFor(messages,()=> 'n:确认');
  }});
  t.after(()=>review.dispose());
  await review.flush();
  for(let i=0;i<60 && calls.length<5;i++) await new Promise(resolve=>setTimeout(resolve,5));
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.deepEqual(calls,[12,2,12,12,12]);
  assert.ok(selected.at(-1).contextSense);
});

test('cloud account and configuration errors stop all requests until manual retry',async t=>{
  for(const error of [Error('login-required'),Error('no-credits'),Error('no-key'),
    Object.assign(Error('Access denied'),{status:403}),Error('upstream 402 Insufficient Balance')]) {
    let calls=0;
    const {review,selected}=setup({autoRetryDelays:[1],async complete(messages){
      if(++calls===1) throw error;
      return answerFor(messages,()=> 'n:确认');
    }});
    t.after(()=>review.dispose());
    await review.flush();
    await review.flush();
    assert.equal(calls,1,error.message);
    await review.flush(true);
    assert.ok(selected.every(w=>w.contextSense));
  }
});

test('rate limit during direct review pauses all groups and resumes only unresolved words',async t=>{
  const calls=[];
  const {review,selected}=setup({retryDelays:[],autoRetryDelays:[5],async complete(messages){
    calls.push(wordsOf(messages));
    if(calls.length===1) return answerFor(messages,(_,i)=>i<8 ? null : 'n:确认');
    if(calls.length===2) throw Object.assign(Error('too-many'),{status:429});
    return answerFor(messages,()=> 'n:确认');
  }});
  t.after(()=>review.dispose());
  await review.flush();
  assert.deepEqual(calls.map(c=>c.length),[12,4]);
  for(let i=0;i<60 && calls.length<3;i++) await new Promise(resolve=>setTimeout(resolve,5));
  assert.deepEqual(calls[2],selected.filter((_,i)=>i<8 || i>=12).map(w=>w.base));
  assert.ok(selected.every(w=>w.contextSense));
});

test('parallel review accepts out-of-order replies, coalesces flush and respects edits', async t=>{
  const jobs=[];
  const {review,selected}=setup({complete(messages){
    return new Promise(resolve=>jobs.push({words:wordsOf(messages),finish:()=>resolve(answerFor(messages,()=> 'n:语境义'))}));
  }},26);
  t.after(()=>review.dispose());
  const flush=review.flush();
  const ready=async n=>{
    for(let i=0;i<100 && jobs.length<n;i++)await new Promise(r=>setTimeout(r,5));
    assert.equal(jobs.length,n);
  };
  await ready(3);
  assert.equal(review.flush(),flush);
  const removed=selected.shift();
  selected[0].contextSense={source:'manual',items:['人工']};
  jobs[2].finish();
  await new Promise(r=>setTimeout(r,0));
  assert.equal(selected.at(-1).contextSense.source,'ai');
  assert.equal(selected[12].contextSense,undefined);
  jobs[0].finish();jobs[1].finish();
  await flush;
  assert.equal(removed.contextSense,undefined);
  assert.equal(selected[0].contextSense.source,'manual');
  assert.ok(selected.every(w=>w.contextSense));
  assert.equal(jobs.flatMap(j=>j.words).length,26);
});

test('new selections join a running review without requesting in-flight positions twice',async t=>{
  let release;
  const calls=[];
  const {review,selected}=setup({async complete(messages){
    calls.push(wordsOf(messages));
    if(calls.length===1)await new Promise(r=>release=r);
    return answerFor(messages,()=> 'n:确认');
  }});
  t.after(()=>review.dispose());
  const added=selected.splice(12);
  const first=review.flush();
  for(let i=0;i<100&&!release;i++)await new Promise(r=>setTimeout(r,5));
  selected.push(...added);
  assert.equal(review.flush(),first);
  await new Promise(r=>setTimeout(r,5));
  assert.ok(added.every(w=>w.contextSense));
  release();
  await first;
  assert.deepEqual(calls.map(c=>c.length),[12,2]);
});
