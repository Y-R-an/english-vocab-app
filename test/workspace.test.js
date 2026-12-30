import test from 'node:test';
import assert from 'node:assert/strict';
import { selectionKey, preserveExamEdits } from '../public/flow.js';

function make(names) {
  const words=names.map((base,i)=>({uid:'w'+i, base,items:['初始'],senses:[{t:'初始'}]}));
  const data={usageId:'A',source:'a b c',words,phrases:[],sentences:[],marks:{},dir:'random'};
  data.selection=selectionKey(data);
  return data;
}
test('重排后手改义项与留空跟随原词，新增词保留初值',()=>{
  const old=make(['a','b']), next=make(['b','c']);
  old.words[1].senses[0].t='手改';
  old.marks['w1:en']=true;
  next.marks={'w1:s0':true,'w0:s0':true};
  preserveExamEdits(old,next);
  assert.deepEqual(next.marks,{'w0:en':true,'w1:s0':true});
  assert.equal(next.words[0].senses[0].t,'手改');
  assert.equal(next.words[1].senses[0].t,'初始');
  assert.notEqual(next.words[0].senses,old.words[1].senses);
});
test('独立材料、分支和变化后的语境义不继承旧编辑',()=>{
  for(const patch of [{historyId:'different'},{source:'other'},{usageId:'B'},{}]){
    const old=make(['a']), next=Object.assign(make(['a']),patch);
    old.marks['w0:en']=true;
    if(!Object.keys(patch).length) {
      next.words[0].items=['新义项'];
      next.selection=selectionKey(next);
    }
    preserveExamEdits(old,next);
    assert.deepEqual(next.marks,{});
  }
});
test('考查中单独添加和删除的词在调整选词后保留',()=>{
  const old=make(['a','b']), next=make(['b','c']);
  old.words.pop();
  old.words.push({uid:'w99',base:'d'});
  preserveExamEdits(old,next);
  assert.deepEqual(next.words.map(w=>w.base),['c','d']);
});
