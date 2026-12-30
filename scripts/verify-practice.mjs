// Run from Folio with Node 22+ and Chrome. Isolated local profile, no external AI.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {tmpdir} from 'node:os';
const dir=mkdtempSync(resolve(tmpdir(),'folio-mobile-'));
const port=Number(process.env.BENCH_PORT||5419);
const base='http://127.0.0.1:'+port;
const server=spawn(process.execPath,['scripts/serve-static.mjs'],{env:{...process.env,PORT:String(port)}});
const chrome=spawn(process.env.CHROME||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--remote-debugging-port='+(port+1),'--user-data-dir='+dir,'--no-first-run','about:blank'],{stdio:'ignore'});
async function wait(fn){
  for(let i=0;i<900;i++){if(await fn())return; await sleep(20)}
  throw Error('timeout '+fn);
}
try{
  let tabs;
  await wait(async()=>{try{tabs=await(await fetch('http://127.0.0.1:'+(port+1)+'/json/list')).json();return (await fetch(base+'/public/select.html')).ok}catch{return false}});
  const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
  await new Promise(r=>ws.onopen=r);
  let id=0;
  const pending=new Map();
  ws.onmessage=e=>{
    const m=JSON.parse(e.data);
    if(m.method==='Runtime.exceptionThrown')console.error(m.params.exceptionDetails.exception?.description);
    if(m.id){pending.get(m.id)(m.result);pending.delete(m.id)}
  };
  const send=(method,params={})=>new Promise(r=>{pending.set(++id,r);ws.send(JSON.stringify({id,method,params}))});
  const run=async expression=>{
    const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(r?.exceptionDetails)throw Error(r.exceptionDetails.exception.description);
    return r?.result?.value;
  };
  await send('Runtime.enable');
  await send('Page.enable');
 await send('Network.setBypassServiceWorker',{bypass:true})
 await send('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.setItem('folio:guide:v1','1');const priorFetch=fetch;window.fetch=(u,o)=>String(u).startsWith('/api/ai')?Promise.resolve(Response.json({configured:false})):priorFetch(u,o)"})
  const mobile=!process.env.DESKTOP;
  await send('Emulation.setDeviceMetricsOverride',{width:mobile?393:1280,height:mobile?852:820,deviceScaleFactor:1,mobile});
  if(mobile)await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
  await send('Page.navigate',{url:base+'/public/home.html'});
  await wait(()=>run("!!document.getElementById('welcome-pencil')"));
  await sleep(650);
  await run(`window.calls=[];const orig=window.fetch;window.fetch=(url,...args)=>{
    if(String(url).includes('/api/ai'))calls.push(String(url));return orig(url,...args)
  }`);
  const step=()=>run("document.getElementById('practice')?.dataset.step");
  async function check(id){
    await sleep(315);
    assert.equal(await step(),id);
  }
  async function press(selector,drag=false){
    const points=await run(`Array.from(document.querySelectorAll('${selector}'),el=>{
      const r=el.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}
    })`);
    assert.ok(points.length,selector);
    const a=points[0],b=drag?points.at(-1):a;
    const touch=(type,p)=>send('Input.dispatchTouchEvent',{type,touchPoints:p?[p]:[]});
    const mouse=(type,p)=>send('Input.dispatchMouseEvent',{type,...p,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1});
    if(mobile)await touch('touchStart',a);else await mouse('mousePressed',a);
    if(drag){
      if(mobile)await sleep(370);
      if(mobile)await touch('touchMove',b);else await mouse('mouseMoved',b);
      await sleep(65);
    }
    if(mobile)await touch('touchEnd');else await mouse('mouseReleased',b);
  }
  await run("document.getElementById('read-preview').scrollIntoView({block:'center'})");
  await press('#read-preview');
  const proceed=()=>press('#practice [data-next]');
  for(const id of ['paper','rail','bar','global','actions','pages']){
    await check(id);await proceed();
  }
  await check('word');
  await press('#doc [data-practice]');await check('wordResult');
  assert.ok(await run("document.querySelector('#words').innerText.includes('习惯')"));
  await proceed();await check('phrase');
  await press('#doc [data-practice]',true);await sleep(400);
  assert.ok(await run("document.querySelector('#phrase-picker').open"),'picker');
  await press('#picker-save');await check('phraseResult');
  assert.ok(await run("document.querySelector('#phrases').innerText.includes('少量')"));
  await proceed();await check('sentence');
  await press('#doc [data-practice]',true);await check('sentenceResult');
  assert.ok(await run("document.querySelector('#sentences').innerText.includes('收藏')"));
  await proceed();await check('frequency');
  await press('#level-face');await check('range');
  await press('#level-hit');await sleep(420);
  if(await step()==='range')await press('#practice [data-demo]');
  await check('light');
  assert.ok(await run("document.querySelectorAll('#words li').length>=3&&!document.querySelector('#words .sense-pending')"));
  await proceed();await check('display');await proceed();await check('edit');
  await press('#swap');await check('subtitle');
  assert.ok(await run("!!document.querySelector('#src h1') && !document.getElementById('src').isContentEditable"));
  await press('#edit-bar [data-level="2"]');await check('confirm');
  assert.ok(await run("!!document.querySelector('#src h2')"));
  await press('#ok');await check('done');await proceed();
  await check(undefined);
  assert.ok(await run("!!document.getElementById('welcome-pencil')"));
  assert.deepEqual(await run('calls'),[]);
  console.log(mobile?'Touch':'Desktop','practice flow and offline checks passed');
  ws.close();
}finally{
  chrome.kill();server.kill();await sleep(450);
  rmSync(dir,{recursive:true,force:true,maxRetries:4});
}
