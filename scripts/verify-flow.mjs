import assert from 'node:assert/strict';
export async function verify({run,wait,send,sleep}) {
  const check=async(expr)=>assert.ok(await run('!!('+expr+')'),expr);
  const at=async id=>{
    await wait(()=>run(`document.body.classList.contains('flow-${id}')&&!!window.benchReady()`));
    await sleep(180);
    await check("window.shellRefs.every(n=>n.isConnected)&&window.dockRef.isConnected");
    await check("document.querySelectorAll('#pagenav,.token-meter,.edge-light,#history').length===4");
    await check("document.querySelectorAll('[id]').length===new Set([...document.querySelectorAll('[id]')].map(x=>x.id)).size");
  };
  const click=selector=>run(`document.querySelector('${selector}').click()`);
  const go=async id=>{

    await click('.pagenav a[href="/public/'+id+'.html"]');await at(id)};
  await run(`window.dockRef=document.querySelector('.dock');window.original=document.querySelector('#doc');document.querySelector('#scroll').scrollTop=185;document.querySelector('#rail-scroll').scrollTop=145;true`);
  await go('exam');
  await run("window.examRef=document.querySelector('.paper');true");
  await click('#sec-w [data-mode="edit"]');
  await run("document.querySelector('.editing .zh').value='独立编辑；测试'");
  await go('sheet');
  await check("JSON.parse(sessionStorage['sheet-v1']).words[0].items[0]==='独立编辑'");
  await run(`for (const id of ['sheet-name','sheet-note']){const input=document.getElementById(id);input.value='Folio '+id;input.dispatchEvent(new Event('input'))}`);
  await run("history.back()");
  await at('exam');
  await check("examRef.isConnected&&examRef.textContent.includes('独立编辑')");
  await run("history.forward()");
  await at('sheet');
  await check("document.querySelector('#sheet-name').value==='Folio sheet-name'");
  await go('select');
  await check("original.isConnected&&document.querySelector('#scroll').scrollTop===185&&document.querySelector('#rail-scroll').scrollTop===145");
  await go('exam');
  await check("examRef.isConnected&&examRef.textContent.includes('独立编辑')");
  await go('sheet');
  await check("document.querySelector('#sheet-note').value==='Folio sheet-note'");
  console.log('PASS edit, title, note, scroll, back/forward, shared nodes');
  await go('select');
  await run("document.querySelectorAll('#words .x')[4].click()");
  await sleep(120);
  await go('exam');
  await check("document.querySelectorAll('#sec-w [data-uid]').length===31");
  await check("document.querySelector('#sec-w').textContent.includes('独立编辑')");
  await go('sheet');
  await check("JSON.parse(sessionStorage['sheet-v1']).words.length===31");
  await send('Emulation.setDeviceMetricsOverride',{width:480,height:880,deviceScaleFactor:1,mobile:false});
  await go('select');
  await check('getComputedStyle(dockRef).flexDirection==="row"');
  await go('exam');
  await click('#stats-btn');
  await check("document.querySelector('#stats-btn').ariaExpanded==='true'");
  await go('sheet');
  await click('#paper-btn');
  await check("document.querySelector('#paper-btn').ariaExpanded==='true'");
  await run("dispatchEvent(new Event('beforeprint'))");
  await check("document.body.classList.contains('print-a4')");
  await run("dispatchEvent(new Event('afterprint'))");
  await go('select');
  await run("dispatchEvent(new Event('beforeprint'));dispatchEvent(new Event('afterprint'))");
  await check("!document.body.classList.contains('print-a4')");
  console.log('PASS cache invalidation, portrait, controls, print lifecycle');
  const origin=await run('location.origin');
  for(const id of ['exam','sheet']){
    await send('Page.navigate',{url:origin+'/public/'+id+'.html'});
    await wait(()=>run("document.body?.classList.contains('flow-"+id+"') && window.readyAt && !!document.querySelector('.edge-light canvas')"));
    await run("window.dockRef=document.querySelector('.act-dock');window.shellRefs=[dockRef,document.querySelector('.edge-light canvas'),document.querySelector('#pagenav')];true");
    await go('select');
    await check("document.querySelectorAll('#words li.word').length===31");
    await check("getComputedStyle(document.querySelector('.tool-cursor')).boxShadow.includes('inset')");
    await go('exam');
    await check("document.querySelector('#sec-w').textContent.includes('独立编辑')");
    await go('select');
  }
  console.log('PASS direct entry and reload');
}
