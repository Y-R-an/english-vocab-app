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
  const resize=async(width,height,delay=500)=>{
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
    await sleep(delay);
  };
  await resize(393,852,0);
  await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
  await send('Page.navigate',{url:base+'/public/home.html'});
  await wait(()=>run("!!document.querySelector('#words .w') && !!document.querySelector('.tool-strip')"));
  await sleep(700);
  const point=selector=>run(`(()=>{const r=document.querySelector('${selector}').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`);
  async function gesture(selector,offsets=[]){
    const [x,y]=await point(selector);
    const move=(type,dx=0,dy=0)=>send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:x+dx,y:y+dy}]});
    await move('touchStart');
    for(const offset of offsets){await move('touchMove',...offset);await sleep(34)}
    await move('touchEnd');
    await sleep(630);
  }
  async function checkLayout(){
    assert.equal(await run("document.querySelectorAll('.edge-light').length"),1);
    assert.ok(await run(`(()=>{
      const r=document.querySelector('.edge-light canvas').getBoundingClientRect();
      return r.x<=0&&r.y<=0&&r.right>=innerWidth&&r.bottom>=innerHeight
    })()`));
    const ys=await Promise.all(['.rail-bar .rail-title','#scale-host','#rail-mini'].map(async s=>(await point(s))[1]));
    assert.ok(Math.max(...ys)-Math.min(...ys)<1);
    const errors=await run(`[...document.querySelectorAll('.hl-slice')].map(el=>{
      const token=document.querySelector('#doc [data-gi="'+el.dataset.gi+'"]');
      const box=token.getBoundingClientRect(),r=el.getBoundingClientRect();
      return getComputedStyle(el).visibility!=='visible'||box.right<r.left||box.left>r.right||box.bottom<r.top||box.top>r.bottom;
    })`);
    assert.ok(errors.length>0 && !errors.some(Boolean));
  }
  await checkLayout();
  // A viewport event can arrive on every frame while Safari moves its UI.
  assert.ok(await run(`(async()=>{
    const band=document.querySelector('.band'),path=document.querySelector('.sent-svg path');
    for(let i=0;i<12;i++){
      dispatchEvent(new Event('resize'));
      if(getComputedStyle(document.getElementById('hl')).visibility!=='visible')return false;
      await new Promise(requestAnimationFrame);
    }
    return band?.isConnected && path?.isConnected;
  })()`));
  const hiddenGrip=()=>run("getComputedStyle(document.getElementById('reading-divider'),'::before').opacity==='0'");
  await wait(hiddenGrip);
  assert.ok(await run("getComputedStyle(document.getElementById('pagenav'),'::before').backgroundColor.includes('0.68')"));
  const open=()=>run("document.querySelectorAll('#rail-scroll [data-actions]').length");
  assert.equal(await open(),0);
  await gesture('#words .w',[[2,1]]);
  assert.equal(await open(),1);
  assert.ok(await run(`[...document.querySelectorAll('[data-actions] > .acts button')].filter(b=>b.offsetWidth>=44&&b.offsetHeight>=44).length===4`));
  await gesture('#words .w');
  assert.equal(await open(),0);
  await gesture('.pagenav-steps a:nth-child(2)',[[-10,0],[-36,0],[0,0]]);
  assert.ok(await run("document.body.classList.contains('flow-select') && !document.querySelector('[data-press]')"));
  await resize(852,393);
  const ratio=()=>run("Number(document.querySelector('#reading-divider').getAttribute('aria-valuenow'))");
  const initial=await ratio();
  await gesture('#reading-divider',[[-20,0],[-80,0]]);
  assert.ok(await ratio()<initial);
  await gesture('#reading-divider',[[20,0],[110,0]]);
  assert.ok(await ratio()>=initial);
  await wait(hiddenGrip);
  await checkLayout();
  await gesture('#pagenav',[[0,-20],[0,-70],[0,-115]]);
  assert.ok(await run("document.querySelector('.tool-strip').scrollTop>0"));
  for(const [w,h] of [[393,852],[844,390],[375,812]])await resize(w,h,75);
  await sleep(600);
  await checkLayout();
  const step=n=>run("document.querySelectorAll('.pagenav-steps a')["+n+"].click()");
  await step(1);
  await wait(()=>run("document.body.classList.contains('flow-exam')"));
  await resize(852,393);
  await step(0);
  await wait(()=>run("document.body.classList.contains('flow-select')"));
  await sleep(900);
  await checkLayout();
  await run("document.getElementById('swap').click()");
  await wait(()=>run("!!document.querySelector('#rail #edit-bar:not([hidden])')"));
  for(const [w,h] of [[852,393],[393,852],[320,568]]){
    await resize(w,h);
    assert.ok(await run(`(()=>{
      const bar=document.querySelector('#edit-bar'), paper=document.querySelector('#paper').getBoundingClientRect();
      const rect=bar.getBoundingClientRect(), vertical=innerWidth>innerHeight;
      return !bar.closest('[inert]') && (vertical ? getComputedStyle(bar).boxShadow==='none' : getComputedStyle(bar).borderRadius==='999px')
        && (vertical ? rect.left>paper.right && rect.width<=76 && paper.width>innerWidth*.6 : rect.top>paper.bottom && paper.height>innerHeight*.6)
        && (innerWidth===320 ? bar.scrollWidth>bar.clientWidth :
          bar.scrollWidth<=bar.clientWidth+1 && bar.scrollHeight<=bar.clientHeight+1);
    })()`),'editor toolbar placement at '+w);
  }
  // Simulate the visual viewport shrinking independently of the layout viewport.
  await run(`document.getElementById('stage').style.setProperty('--reading-scale','.72');
    document.getElementById('src').focus();
    document.execCommand('insertText',false,'Folio editor test. '.repeat(140))`);
  for(const [w,h,visible,offset] of [[393,852,480,0],[393,852,440,35],[852,393,172,0]]){
    await resize(w,h);
    const fixedTop=await run("document.getElementById('pagenav').getBoundingClientRect().top");
    await run(`Object.defineProperties(visualViewport,{
      height:{configurable:true,value:${visible}},offsetTop:{configurable:true,value:${offset}}
    });visualViewport.dispatchEvent(new Event('resize'))`);
    await sleep(420);
    assert.ok(await run(`(()=>{
      const src=document.getElementById('src'), box=src.getBoundingClientRect();
      const bar=document.getElementById('pagenav').getBoundingClientRect();
      const tools=document.getElementById('edit-bar').getBoundingClientRect();
      const caret=getSelection().getRangeAt(0).getBoundingClientRect();
      return parseFloat(getComputedStyle(src).fontSize)>=16 &&
        Math.abs(bar.top-${fixedTop})<1 && document.getElementById('pagenav').inert &&
        document.documentElement.hasAttribute('data-tools-idle') &&
        tools.bottom<=visualViewport.offsetTop+visualViewport.height &&
        caret.bottom<=box.bottom && caret.top>=box.top &&
        (innerWidth>innerHeight ? tools.bottom<=box.bottom : visualViewport.offsetTop+visualViewport.height-tools.bottom<22);
    })()`),'keyboard and caret placement at '+w);
  }
  await run(`delete visualViewport.height;delete visualViewport.offsetTop;
    visualViewport.dispatchEvent(new Event('resize'));
    document.getElementById('stage').style.removeProperty('--reading-scale')`);
  await sleep(100);
  assert.ok(await run("!document.querySelector('#stage[data-keyboard]')"));
  await run("document.getElementById('toolbar-handle').click()");
  assert.ok(await run("document.documentElement.hasAttribute('data-tools-idle') && document.getElementById('toolbar-handle').disabled"));
  await run("document.getElementById('edit-cancel').click()");
  await sleep(3100);
  assert.ok(await run("!document.documentElement.hasAttribute('data-tools-idle') && !document.getElementById('pagenav').inert"));
  assert.ok(await run("document.querySelector('#edit-bar').hidden && !document.querySelector('#rail-scroll').inert"));
  console.log('Mobile touch, controls, divider, rotation and restore passed');
  ws.close();
}finally{
  chrome.kill();server.kill();await sleep(450);
  rmSync(dir,{recursive:true,force:true,maxRetries:4});
}
