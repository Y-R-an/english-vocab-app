import {mkdirSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
export async function verify({run,send,sleep,wait}){
 mkdirSync('output/ui-v72',{recursive:true});
 const capture=async name=>{
   const r=await send('Page.captureScreenshot',{format:'png',clip:{x:0,y:0,width:84,height:900,scale:1}});
   writeFileSync('output/ui-v72/'+name+'.png',Buffer.from(r.data,'base64'));
 };
 const baseline=process.argv.includes('--baseline');
 await run(`window.inspectFlow=()=>{
 const rect=e=>e.getBoundingClientRect(),get=s=>document.querySelector(s),nav=get('#pagenav');
 const actions=[...nav.querySelectorAll('[data-tool]')];
 const [g,n,a]=[...nav.querySelectorAll('[data-group]')].map(rect);
 const row=document.documentElement.dataset.tools!=='side';
 const divs=[...nav.querySelectorAll('.tool-divider')].map(d=>{const r=rect(d);return [r.x+r.width/2,r.y+r.height/2]});
 const mids=row?[(g.right+n.left)/2,(n.right+a.left)/2]:[(g.bottom+n.top)/2,(n.bottom+a.top)/2];
 const paper=get('#paper'),doc=get('#doc');
 const cost=nav.querySelector('.token-face strong');
 return {mids,divs,backgrounds:actions.map(b=>getComputedStyle(b).backgroundColor),cost:[cost.textContent,cost.clientWidth,cost.scrollWidth],
 layout:paper?[paper.offsetWidth,doc.offsetHeight,get('#rail').offsetWidth,get('#scroll').scrollTop,get('#rail-scroll').scrollTop]:null,
 css:performance.getEntriesByType('resource').filter(r=>r.name.endsWith('select.css')).length};
 };true`);
 await run("document.querySelector('#scroll').scrollTop=205;document.querySelector('#rail-scroll').scrollTop=102;true");
 const before=await run('inspectFlow()');
 console.log('before',JSON.stringify(before));
 for(const id of ['exam','sheet','select']){
  await run(`document.querySelector('#pagenav a[href="/public/${id}.html"]').click();true`);
  await wait(()=>run(`document.body.classList.contains('flow-${id}')`));
  const data=await run(`window.trace=[];var sample=()=>{trace.push(inspectFlow());if(trace.length<25)requestAnimationFrame(sample)};sample();trace[0]`);
  console.log(id,JSON.stringify(data));
  if(id==='select')await capture((baseline?'old-':'')+'early');
  await sleep(110);
  await capture((baseline?'old-':'')+id);
  await sleep(370);
  const frames=await run('trace');
  console.log('last',JSON.stringify(frames.at(-1)));
  if(baseline)continue;
  const last=frames.at(-1);
  assert.equal(last.divs.length,2);
  last.mids.forEach((x,i)=>assert.ok(Math.abs(x-last.divs[i][1])<1));
  assert.ok(frames.every(f=>f.backgrounds.every(c=>!/^rgb\(0, 0, 0\)|^rgba\(0, 0, 0, 0?\.[1-9]/.test(c))));
  assert.equal(last.cost[1],last.cost[2]);
  const travel=frames.map(f=>f.divs[1][1]);
  console.log('divider frames',new Set(travel).size);
  assert.ok(new Set(travel).size>2);
  if(id==='select')for(const f of frames)assert.deepEqual(f.layout,before.layout);
 }

 if(baseline)return;
 const go=async id=>{

    
   await run(`document.querySelector('#pagenav a[href="/public/${id}.html"]').click();true`);
   await wait(()=>run(`document.body.classList.contains('flow-${id}')`));
 };
 for(const width of [480,760,1440]){
   await go('exam');
   await send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
   await sleep(40);
   await go('select');
   const initial=await run('inspectFlow().layout');
   await sleep(1050);
   assert.deepEqual(await run('inspectFlow().layout'),initial);
   assert.ok(await run(`(()=>{
     const {divs,mids}=inspectFlow(), mode=document.documentElement.dataset.tools;
     if(mode==='split')mids[1]=(document.querySelector('.pagenav-steps').getBoundingClientRect().bottom+document.querySelector('#dock').getBoundingClientRect().top)/2;
     return divs.every((d,i)=>Math.abs(d[mode==='side'||(mode==='split'&&i===1)?1:0]-mids[i])<1)
       && !document.querySelector('.reflowing');
   })()`));
   console.log('stable return',width,initial);
 }
 for(const id of ['exam','select','exam','sheet','exam','select'])await go(id);
 await sleep(400);
 assert.ok(await run(`document.querySelectorAll('.tool-cursor').length===1 && inspectFlow().css===1 && !document.querySelector('.reflowing')`));
 console.log('PASS rapid switches');
}
