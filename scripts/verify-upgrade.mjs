import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
export async function verify({run,wait,send,sleep}){
 const click=s=>run(`document.querySelector(${JSON.stringify(s)}).click();true`);
 const go=async id=>{
   await click('.pagenav a[href="/public/'+id+'.html"]');
   await wait(()=>run("document.body.classList.contains('flow-"+id+"')&&!!window.benchReady()"));
   await sleep(200);
 };
 const check=async expr=>assert.ok(await run('!!('+expr+')'),expr);
 const confirm=async()=>{
   await wait(()=>run("document.querySelector('.pagenav a[href*=sheet]').ariaDisabled==='false'"));
   await go('sheet');
 };
 await run(`window.realFetch=fetch;window.fetch=async(url,options)=>{
   if(url==='/api/ai/status')return Response.json({balanceSupported:true});
   if(url==='/api/ai/balance')return window.simulateError?new Response('',{status:502}):Response.json({is_available:true,balance_infos:['CNY','USD'].map(currency=>({currency,total_balance:'3',topped_up_balance:'2',granted_balance:'1'}))});
   if(url==='/api/folio/balance')return Response.json({credits:456,spent:123,history:[{delta:-2,reason:'read',created_at:1}]});
   return realFetch(url,options)
 };true`);
 await click('.token-face');await sleep(140);
 await check("['CNY','USD','赠送 1'].every(t=>document.querySelector('.balance').textContent.includes(t))");
 await click('.balance-modes button:nth-child(2)');await sleep(60);
 await check("document.querySelector('.balance').textContent.includes('456')");
 await run('window.simulateError=true');await click('.balance-modes button');await sleep(80);
 await check("document.querySelector('.balance').textContent.includes('失败')");
 await run('window.fetch=realFetch;true');await click('.token-face');
 console.log('PASS balances and failure (mock)');
 const swipe=async dx=>run(`(()=>{const el=document.querySelector('.paper,.stage');for(const type of ['touchstart','touchend']){
  const t=new Touch({identifier:1,target:el,clientX:type==='touchstart'?300:300+${dx},clientY:120});
  el.dispatchEvent(new TouchEvent(type,{bubbles:true,touches:type==='touchstart'?[t]:[],changedTouches:[t]}))
 }})()`);
 await swipe(-130);
 await wait(()=>run("document.body.classList.contains('flow-exam')"));
 await click('#sec-w .manage-word');
 await run("let field=document.querySelector('.vocab-dialog input[aria-label=释义]');field.value='例子';field.dispatchEvent(new Event('input'))");
 await click('.vocab-dialog footer button:last-child');
 await check("document.querySelector('.pagenav a[href*=sheet]').ariaDisabled==='false'");
 await swipe(-130);
 await wait(()=>run("document.body.classList.contains('flow-sheet')"));
 await check("JSON.parse(sessionStorage['sheet-v1']).words[0].items.includes('例子')");
 await go('exam');
 await click('#sec-w [data-history="-1"]');
 await check("!document.querySelector('#sec-w').textContent.includes('例子')");
 await click('#sec-w [data-history="1"]');
 await check("document.querySelector('#sec-w').textContent.includes('例子')");
 for(const scope of ['recitation','dictation']){
    await click('#new-section');await click('.scope-dialog input[value='+scope+']');await click('.scope-dialog button[value=ok]');
    await wait(()=>run("!document.querySelector('.scope-dialog')"));
    await run(`(()=>{const section=document.querySelector('.custom:last-child'),title=section.querySelector('input'),body=section.querySelector('textarea');
    title.value='${scope}';title.dispatchEvent(new Event('input'));body.value='隐藏 mixed 中文\\n'+('Read 中文 with Folio.\\n'.repeat(180));body.dispatchEvent(new Event('input'));body.setSelectionRange(0,8);section.querySelector('button').click()})()`);
 }
 await confirm();
 await run(`for(const id of ['sheet-name','sheet-note']){
    const e=document.getElementById(id);e.value=id==='sheet-name'?'标题 Test '.repeat(10):'页首备注 '.repeat(26);e.dispatchEvent(new Event('input'))
 }`);
 await run("document.querySelector('#print-color').value='mono';document.querySelector('#print-color').dispatchEvent(new Event('change'))");
 for(const mode of ['recite','dict']){
   await click('#seg [data-mode='+mode+']');await sleep(340);
   const result=await run(`(()=>{const pages=document.querySelector('#pages'),text=pages.textContent;
    return [pages.querySelectorAll('.page').length,pages.querySelectorAll('.head').length,text.includes('recitation'),text.includes('dictation'),text.includes('隐藏'),text.split('Read').length-1,[...pages.querySelectorAll('.col')].every(c=>c.scrollHeight<=c.parentElement.clientHeight+1)]})()`);
   console.log(mode,result);
   assert.ok(result[0]>1);
   assert.deepEqual(result.slice(1),[1,mode==='recite',mode==='dict',mode==='recite',180,true]);
   const pdf=await send('Page.printToPDF',{preferCSSPageSize:true,printBackground:true});
   writeFileSync('output/ui-v76/'+mode+'.pdf',Buffer.from(pdf.data,'base64'));
 }
 await check("getComputedStyle(document.querySelector('#pages .p')).color==='rgb(57, 57, 57)'");
 await click('#sheet-words button');
 await run("field=document.querySelector('.vocab-dialog input[aria-label=释义]');field.value='清单同步';field.dispatchEvent(new Event('input'))");
 await click('.vocab-dialog footer button:last-child');
 await go('exam');
 await check("document.querySelector('#sec-w').textContent.includes('清单同步')");
 await go('select');
 await check("!document.querySelector('#words').textContent.includes('清单同步')");
 const url=await run("location.origin+'/public/select.html?hist='+JSON.parse(sessionStorage['sheet-v1']).historyId");
 await run("sessionStorage.clear()");
 await send('Page.navigate',{url});
 await wait(()=>run("location.search.includes('hist=')&&!!document.querySelector('#words li')"));
 await check("!document.querySelector('#words').textContent.includes('清单同步')");
 await go('exam');
 await check("document.querySelector('#sec-w').textContent.includes('清单同步')");
 await click('#sec-w [data-history="-1"]');
 await check("document.querySelector('#sec-w').textContent.includes('例子')");
 await click('#sec-w [data-history="1"]');
 await check("document.querySelector('#sec-w').textContent.includes('清单同步')");
 console.log('PASS swipe, mono, reopen project, undo/redo');
 console.log('PASS gate, undo, redo, custom scopes, multi-page, sheet edit sync');
}
