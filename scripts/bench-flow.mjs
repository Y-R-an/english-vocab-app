// Run from Folio with Node 22+ and Chrome. Isolated local profile, no external AI.
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
const dir=mkdtempSync(resolve('output/flow-profile-'));
const port=Number(process.env.BENCH_PORT||5419);
const base='http://127.0.0.1:'+port;
const server=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:String(port)},stdio:['ignore','ignore','inherit']});
const chrome=spawn(process.env.CHROME||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--remote-debugging-port='+(port+1),'--user-data-dir='+dir,'--no-first-run','about:blank'],{stdio:'ignore'});
async function wait(fn){
  for(let i=0;i<3000;i++){if(await fn())return; await sleep(20)}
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
  await send('Network.setBypassServiceWorker',{bypass:true});
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  if(process.argv.includes('--guide'))await import('./verify-guide.mjs').then(m=>m.verify({base,run,wait,send,sleep}));
  await send('Page.addScriptToEvaluateOnNewDocument',{source:`if(location.pathname.startsWith('/public/')){
    localStorage.setItem('folio:guide:v1','1');
    if(!sessionStorage.getItem('folio:select-draft:v1')){
      const names='apple tree fruit city river garden road moon earth sky mountain ocean star sun cloud rain paper school house bird lake flower stone book window clock door hand face table water wind'.split(' ');
      const text=(names.join(' ')+'. ').repeat(16);
      sessionStorage.setItem('folio:select-draft:v1',JSON.stringify({v:1,text,payload:{v:1,source:text,usageId:'bench',words:names.map(base=>({base,pos:'n',abbr:'n.',items:['示例','测试'],contextSource:'manual'})),phrases:[],sentences:[]}}));
    }
    window.benchReady=()=>{
      const page=document.body?.className.split(' ')[0];
      const selector={'flow-select':'#words li','flow-exam':'#sec-w [data-uid]','flow-sheet':'#pages .page'}[page];
      return selector&&document.querySelector(selector)&&document.querySelector('.pagenav [aria-current=page]')?.pathname===location.pathname;
    };
    let reported='';
    function sample(){
      if(benchReady()&&reported!==location.pathname){
        reported=location.pathname;
        requestAnimationFrame(()=>{window.readyAt=performance.timeOrigin+performance.now()});
      }
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  }`});
  await send('Page.navigate',{url:base+'/public/select.html'});
  try{
    await wait(()=>run('!!window.readyAt'));
    await sleep(500);
    await run("window.shellRefs=['.edge-light canvas','#pagenav','.token-face'].map(s=>document.querySelector(s));true");
    for(let i=0;i<5;i++)for(const step of ['exam','sheet','select']){
      if(step==='sheet'){
        if(await run("!!document.getElementById('confirm-range')"))throw Error('unexpected confirmation');
        await wait(()=>run("document.querySelector('.pagenav a[href*=sheet]')?.getAttribute('aria-disabled')==='false'"));
      }
      const start=await run(`(()=>{const t=performance.timeOrigin+performance.now();document.querySelector('.pagenav a[href="/public/${step}.html"]').click();return t})()`);
      await wait(()=>run('window.readyAt>'+start));
      const end=await run('window.readyAt');
      console.log(i,step,Math.round(end-start));
      await sleep(260);
    }
    console.log('persistent',await run('window.shellRefs?.every(n=>n?.isConnected)'));
    if(process.argv.includes('--groups'))await import('./verify-pos-groups.mjs').then(m=>m.verify({run,wait,send,sleep}));
    if(process.argv.includes('--versions'))await import('./verify-versions.mjs').then(m=>m.verify({run,wait,send,sleep}));
    if(process.argv.includes('--upgrade'))await import('./verify-upgrade.mjs').then(m=>m.verify({run,wait,send,sleep}));
    if(process.argv.includes('--pos'))await import('./verify-pos.mjs').then(m=>m.verify({run,wait,send,sleep}));
    if(process.argv.includes('--motion'))await import('./verify-motion.mjs').then(m=>m.verify({run,wait,send,sleep}));
    if(process.argv.includes('--ui'))await import('./verify-toolbar.mjs').then(m=>m.verify({run,wait,send,sleep}));
    if(process.argv.includes('--pdf'))await import('./verify-pdf.mjs').then(m=>m.verify({run,wait,send,sleep}));
    if(process.argv.includes('--verify'))await import('./verify-flow.mjs').then(m=>m.verify({run,wait,send,sleep}));
    if(process.argv.includes('--material'))await import('./verify-material.mjs').then(m=>m.verify({run,wait,send,sleep}));
  } catch(e){console.error(await run('[location.href,document.body.innerText.slice(0,200)]'));throw e}
  finally{ws.close()}
}finally{
  chrome.kill();server.kill();await sleep(450);
  rmSync(dir,{recursive:true,force:true,maxRetries:4});
}
