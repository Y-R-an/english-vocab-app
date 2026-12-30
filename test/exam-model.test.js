import test from 'node:test';
import assert from 'node:assert/strict';
import { distribute, defaultRow, toggleBlank, toggleRange, toggleSense, editSenses } from '../src/exam-model.js';
import { alignMessages, normalizeAlign } from '../src/ai.js';

const word = (_, i=0) => ({uid:'w'+i, senses:['苍白的','暗淡的','无力的'].map((t,i)=>({t,on:i<2}))});

test('随机分配在单词、短语和整篇三个范围都相差至多一条，句中留空不变', () => {
  for (let n=0;n<12;n++) for (let m=0;m<6;m++) {
    const exam = {words:Array.from({length:n},word),phrases:Array.from({length:m},(_,i)=>({uid:'p'+i,zh:'译文'})),marks:{s0:true,'s0:w3':true}};
    distribute(exam,'random');
    assert.equal(exam.marks['s0:w3'],true);
    for (const list of [exam.words,exam.phrases,[...exam.words,...exam.phrases]]) {
      const count = list.filter(row=>exam.marks[row.uid+':en']).length;
      assert.ok(Math.abs(2*count-list.length)<=1);
    }
    assert.equal(Object.keys(exam.marks).length,n+m+2);
    assert.ok(!Object.keys(exam.marks).some(k=>k.endsWith(':s1')));
  }
});
test('考中文只框首个收录义项，全部框中文后英文自动取消',()=>{
  const item=word(), marks={};
  defaultRow(item,marks,'e2c');
  assert.deepEqual(marks,{'w0:s0':true});
  toggleBlank(item,marks,'w0:en');
  assert.deepEqual(marks,{'w0:s0':true,'w0:en':true});
  toggleBlank(item,marks,'w0:s1');
  assert.deepEqual(marks,{'w0:s0':true,'w0:s1':true});
  toggleBlank(item,marks,'w0:en');
  assert.deepEqual(marks,{'w0:s1':true,'w0:en':true});
  toggleSense(item,marks,0);
  assert.deepEqual(marks,{'w0:s1':true});
  assert.equal(toggleSense(item,marks,1),false);
});
test('忽略灰色义项，切换收录后跟随首个已收录义项',()=>{
  const item=word(), marks={};
  defaultRow(item,marks,'e2c');
  toggleBlank(item,marks,'w0:s2');
  toggleSense(item,marks,0);
  assert.deepEqual(marks,{'w0:s1':true});
  defaultRow(item,marks,'e2c');
  assert.deepEqual(marks,{'w0:s1':true});
});
test('中英文分号编辑、改名和调序保留原义项收录和留空',()=>{
  const item=word(), marks={};
  defaultRow(item,marks,'e2c');
  editSenses(item,marks,'无力的; 暗淡；苍白的；');
  assert.deepEqual(item.senses.map(s=>s.on),[false,true,true]);
  assert.deepEqual(marks,{'w0:s2':true});
  editSenses(item,marks,'无力的');
  assert.equal(item.senses[0].on,true);
  assert.deepEqual(marks,{'w0:s0':true});
});
test('短语两端互斥，无法同时挖空',()=>{
  const item={uid:'p0',zh:'附近'},marks={};
  defaultRow(item,marks,'c2e');
  toggleBlank(item,marks,'p0:zh');
  assert.deepEqual(marks,{'p0:zh':true});
  toggleBlank(item,marks,'p0:en');
  assert.deepEqual(marks,{'p0:en':true});
});
test('对齐沿用手工译文，模型修改的文本不会替换原句',()=>{
  const ref='他的脸苍白。';
  assert.equal(JSON.parse(alignMessages('His face was pale.',['pale'],ref)[1].content).reference,ref);
  const data=normalizeAlign({zh:'脸色苍白。',spans:[{i:0,text:'苍白'}]},1,ref);
  assert.equal(data.zh,ref);
  assert.equal(data.spans[0].start,3);
  assert.equal(normalizeAlign({spans:[{i:0,text:'脸色'}]},1,ref),null);
});

test('短语局部留空取代原有整条留空，重划仅取消范围内的词', () => {
  const phrase = {uid:'p0', text:'in the shadow of', zh:'在……的阴影下'};
  for (const dir of ['c2e','e2c']) {
    const marks = {'p1:en':true};
    defaultRow(phrase, marks, dir);
    toggleRange(phrase, marks, ['p0:w1']);
    assert.deepEqual(marks, {'p1:en':true, 'p0:w1':true});
    toggleRange(phrase, marks, ['p0:w0','p0:w1','p0:w2']);
    assert.deepEqual(marks, {'p1:en':true, 'p0:w0':true,'p0:w1':true,'p0:w2':true});
    toggleRange(phrase, marks, ['p0:w2','p0:w1']);
    assert.deepEqual(marks, {'p1:en':true, 'p0:w0':true});
    defaultRow(phrase, marks, 'c2e');
    assert.deepEqual(marks, {'p1:en':true,'p0:en':true});
  }
});

test('句中跨标点划选时启用该句，保留其他位置，空范围无副作用', () => {
  const sentence = {uid:'s2', grammar:null};
  const marks = {'s2:w0':true};
  toggleRange(sentence, marks, []);
  assert.deepEqual(marks, {'s2:w0':true});
  toggleRange(sentence, marks, ['s2:w2','s2:w4']);
  assert.deepEqual(marks, {s2:true,'s2:w0':true,'s2:w2':true,'s2:w4':true});
  toggleRange(sentence, marks, ['s2:w2','s2:w4']);
  assert.deepEqual(marks, {s2:true,'s2:w0':true});
});

test('句中两次出现的同一个词可以只考第二次，重复译文也能分别定位', () => {
  const ref = '他的喉结几乎看不见，男孩的喉结还不明显。';
  const messages = alignMessages('His Adam’s apple, a boy’s Adam’s apple.', ['Adam’s'], ref, [2]);
  assert.equal(JSON.parse(messages[1].content).blanks[0].occurrence, 2);
  const aligned = spans => normalizeAlign({spans}, 2, ref);
  assert.equal(aligned([{i:0,text:'喉结',occurrence:2}]).spans[0].start, ref.lastIndexOf('喉结'));
  assert.equal(aligned([{i:0,text:'喉结',occurrence:3}]), null);
  assert.deepEqual(aligned([{i:0,text:'喉结'}, {i:1,text:'喉结'}]).spans.map(s => s.start),
    [ref.indexOf('喉结'), ref.lastIndexOf('喉结')]);
});

test('第一次手选替换本句推荐，其他句子不变，保存后可继续增删', () => {
  for (const selected of [['a:w0'], ['a:w3'], ['a:w0','a:w1','a:w2']]) {
    const item = {uid:'a',grammar:null,recommended:true};
    const marks = {a:true,'a:w0':true,'a:w4':true,b:true,'b:w1':true};
    toggleRange(item, marks, selected);
    const expected = {a:true,b:true,'b:w1':true, ...Object.fromEntries(selected.map(k=>[k,true]))};
    assert.deepEqual(marks, expected);
    assert.equal(item.recommended, false);
    const saved = JSON.parse(JSON.stringify(item));
    toggleRange(saved, marks, ['a:w5']);
    assert.deepEqual(marks, {...expected,'a:w5':true});
    toggleRange(saved, marks, selected);
    assert.deepEqual(marks, {a:true,'a:w5':true,b:true,'b:w1':true});
  }
});
