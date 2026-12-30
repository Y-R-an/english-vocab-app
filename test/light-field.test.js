import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advance, createField, setTargets, snapshot } from '../public/light-field.js';

function setup() {
  const f = createField(null, 2476);
  setTargets(f, {n: 100, counts:{n: 80, v: 18, adj: 2}});
  advance(f, 0, 1440, 850, true);
  return f;
}

test('光场以词性比例决定高度，低占比接近底部，零占比平滑消失', () => {
  const f = setup();
  const [n,v,adj] = f.waves;
  assert(n.amplitude > v.amplitude && v.amplitude > adj.amplitude);
  assert(n.center < v.center && v.center < adj.center && adj.center > .8);
  const old = n.weight;
  setTargets(f, {counts:{v:1},n:1});
  advance(f, 33, 1440, 850, false);
  assert(n.weight > 0 && n.weight < old);
  for (let i=0;i<110;i++) advance(f,33,1440,850,false);
  assert.equal(n.weight,0);
  assert.equal(n.amplitude < v.amplitude,true);
  setTargets(f,{});
  for (let i=0;i<110;i++) advance(f,33,1440,850,false);
  assert(!advance(f,33,1440,850,false));
  assert(f.waves.every(w=>w.weight === 0));
});

test('竖屏取同一波面的中心片段，跨页面可延续原相位和随机变化', () => {
  const f = setup();
  for(let i=0;i<120;i++) advance(f,33,1440,850,false);
  const at = (wave, width) => wave.center + wave.amplitude * Math.sin(wave.phase + 2*Math.PI*wave.cycles*120/width);
  const original = f.waves.map(w=>at(w,1440));
  const next = createField(JSON.parse(JSON.stringify(snapshot(f))));
  setTargets(next,{n:100,counts:{n:80,v:18,adj:2}});
  advance(next,0,390,850,false);
  next.waves.forEach((w,i)=>{
    assert(w.cycles <= 390/1300);
    assert(Math.abs(at(w,390)-original[i]) < 1e-10);
  });
  for (const field of [f,next]) advance(field,33,390,850,false);
  assert.deepEqual(f,next);
});

test('快速聚焦保持相位、亮度和驱动量，减少动态时立即到达目标', () => {
  const f = setup();
  for (const focus of ['v','adj','n','v','','n','']) {
    const current=snapshot(f);
    setTargets(f,{n:100,counts:{n:80,v:18,adj:2},focus});
    advance(f,0,1400,850,false);
    f.waves.forEach((w,i)=>{
      const old=current.waves[i];
      assert.equal(w.phase,old.phase);
      assert(Math.abs(w.drive-old.drive)<1e-10 && Math.abs(w.weight-old.weight)<1e-10);
    });
    advance(f,33,1400,850,false);
  }
  const t = f.time;
  assert(!advance(f,33,1400,850,true));
  assert.equal(f.time,t);
  assert(f.waves.every(w=>w.weight===w.target));
});

test('模拟十分钟等比例流动，层级交替、波长有界，波面无瞬时跳变', () => {
  const f=setup();
  setTargets(f,{n:2,counts:{n:1,v:1}});
  advance(f,0,1400,850,true);
  let flips=0,first=f.waves[0].layer>f.waves[1].layer;
  for(let i=0;i<18000;i++){
    const prior=f.waves.map(w=>[w.phase,w.layer,w.amplitude,w.cycles]);
    advance(f,1000/30,1400,850,false);
    const top=f.waves[0].layer>f.waves[1].layer;
    if(first!==top) flips++;
    first=top;
    f.waves.forEach((w,j)=>{
      const [p,l,a,c]=prior[j];
      assert(Math.abs(p-w.phase)<.04 && Math.abs(Math.log(l/w.layer))<.05);
      assert(Math.abs(a-w.amplitude)<.002 && Math.abs(c-w.cycles)<.005);
      assert(1400/w.cycles>=1300 && 1400/w.cycles<=1820);
      assert(w.center>w.amplitude && w.center+w.amplitude<1);
    });
  }
  assert(flips>15);
});

test('聚焦单词不影响任何一条色波的相位、目标或运动',()=>{
  const a=setup(),b=setup();
  for (const focus of ['n','v','adj','','n']){
    setTargets(a,{counts:{n:80,v:18,adj:2},n:100,focus});
    advance(a,34,900,1100,false);
    advance(b,34,900,1100,false);
    assert.deepEqual(a.waves,b.waves);
  }
});

test('空词篮筛选时波幅渐升，清空可中断，减少动态效果时立即就位',()=>{
  const f=createField(null,123);
  const pick={n:40,counts:{n:40},rise:true};
  const wave=f.waves[0];
  setTargets(f,pick);
  advance(f,0,1200,800,false);
  assert.equal(wave.height,0);
  for(let i=0;i<10;i++)advance(f,40,1200,800,false);
  assert(wave.height>0 && wave.height<.35);
  const before=wave.height;
  setTargets(f,{});
  assert.equal(wave.height,before);
  assert.equal(f.riseMs,0);
  setTargets(f,pick);
  advance(f,0,1200,800,true);
  assert.equal(f.riseMs,0);
  assert.equal(wave.height,1);
});

test('清空时保留当前波形，逐渐回落，可随时重新选词',()=>{
  const f=setup(), wave=f.waves[0];
  const start=wave.weight;
  setTargets(f,{fall:true});
  advance(f,0,1440,850,false);
  assert.equal(wave.weight,start);
  for(let i=0;i<10;i++)advance(f,40,1440,850,false);
  assert(wave.weight>start*.65 && wave.weight<start);
  const mid=wave.weight;
  setTargets(f,{n:1,counts:{v:1}});
  assert.equal(f.fallMs,0);
  assert.equal(wave.weight,mid);
  setTargets(f,{fall:true});
  advance(f,0,1440,850,true);
  assert.equal(f.fallMs,0);
  assert.equal(wave.weight,0);
});
