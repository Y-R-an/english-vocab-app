import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceSpring,springCurve} from '../public/spring.js';

test('弹簧按时间推进，反向时保留当前速度',()=>{
  const a={x:0,v:0}, b={...a};
  advanceSpring(a,1,.1,.39,.29);
  for(let i=0;i<12;i++)advanceSpring(b,1,1/120,.39,.29);
  assert.ok(Math.abs(a.x-b.x)<1e-10 && Math.abs(a.v-b.v)<1e-10);
  const before={...a};
  advanceSpring(a,0,0,.43,.21);
  assert.deepEqual(a,before);
  advanceSpring(a,0,.001,.43,.21);
  assert.ok(a.x>before.x);
});

test('页面与控件曲线具有固定端点和有限回弹',()=>{
  for(const bounce of [.19,.21,.27]){
    const values=springCurve(bounce).slice(7,-1).split(',').map(Number);
    assert.equal(values[0],0);
    assert.equal(values.at(-1),1);
    assert.ok(Math.max(...values)>1 && Math.max(...values)<1.05);
    assert.ok(Math.abs(1-values.at(-2))<.002);
  }
});
