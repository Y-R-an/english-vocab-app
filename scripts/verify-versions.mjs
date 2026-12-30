import assert from 'node:assert/strict';
export async function verify({run,wait,send,sleep}){
 const init=await send('Page.addScriptToEvaluateOnNewDocument',{source:`{
 const text="We must address the issue. My address is here.";
 const sentences=['We must address the issue.','My address is here.'].map((text,i)=>({text,zh:'原句'+i,grammar:{clauses:[],points:[]},sentenceKey:'0:'+i}));
 sessionStorage.setItem('folio:select-draft:v1',JSON.stringify({v:1,text,payload:{source:text,usageId:'version',words:[{base:'address'}],phrases:[{text:'the issue',zh:'原短语',contextSource:'manual'}],sentences}}));
 }`});
 const reload=async()=>{
   await run('window.oldPage=true');await send('Page.reload');
   await wait(()=>run("!window.oldPage&&!!document.querySelector('#sentences .redo')"));
   await sleep(350);
 };
 await reload();await send('Page.removeScriptToEvaluateOnNewDocument',init);
 assert.ok(await run(`(()=>{const el=document.getElementById('rail-scroll');el.style.height='118px';el.style.flex='none';
 const titles=[...document.querySelectorAll('.rail-sec>.rail-title')];
 const ok=titles.every(t=>getComputedStyle(t).backgroundColor==='rgba(0, 0, 0, 0)'&&getComputedStyle(t).position==='sticky'&&t.offsetHeight>0)&&titles.every((t,i)=>{
   const y=el.getBoundingClientRect().top;el.scrollTop+=t.getBoundingClientRect().top-y+4;
   return Math.abs(t.getBoundingClientRect().top-y)<2&&(i===0||titles[i-1].getBoundingClientRect().bottom<=y+1)
 });
 el.style.height='';el.style.flex='';el.scrollTop=0;return ok})()`),'sticky headings');
 const click=s=>run(`document.querySelector(${JSON.stringify(s)}).click();true`);
 await run(`window.calls=[];const priorFetch=fetch;window.fetch=async(url,opt)=>{
  if(url!='/api/ai')return priorFetch(url,opt);
  const body=JSON.parse(opt.body);calls.push(body);
  return Response.json({ok:true,data:{clauses:[],points:[],note:'语法'},items:body.task==='translate'?[{i:0,zh:'新翻译'}]:[{w:body.items?.[0].w,zh:'新释义',pos:'v'}]});
 };true`);
 for(const id of ['words','phrases','sentences']){
   const root='#'+id+' li:first-child ';
   const text=()=>run('document.querySelector("'+root.trim()+'").textContent');
   const title=id==='sentences'?'新翻译':'新释义';
   await click(root+'.redo');await sleep(250);
   console.log(id,(await text()).slice(0,130));
   assert.ok((await text()).includes(title));
   const count=await run('calls.length');
   await click(root+'[data-step="-1"]');await sleep(150);
   assert.ok(!(await text()).includes(title));
   await click(root+'[data-step="1"]');await sleep(150);
   assert.ok((await text()).includes(title));assert.equal(await run('calls.length'),count);
 }
 assert.deepEqual(await run('calls.map(c=>c.task)'),['gloss','gloss','grammar','translate']);
 assert.equal(await run('calls[2].sentence'),"We must address the issue.");
 assert.equal(await run('calls[3].sentences[0]'),"We must address the issue.");
 await reload();
 assert.ok(await run("document.querySelector('#sentences').textContent.includes('原句1')"));
 for(const id of ['words','phrases','sentences']){
   assert.ok(await run("!document.querySelector('#"+id+" [data-step]').disabled"));
 }
 console.log('PASS AI versions (mock), targeting, no-call undo/redo and reload');
}
