import assert from 'node:assert/strict';
import {writeFileSync,mkdirSync} from 'node:fs';
export async function verify({base,run,send,wait,sleep}){
  const click=s=>run('document.querySelector('+JSON.stringify(s)+').click()');
  const resize=(width,height)=>send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  const shot=async name=>{
    mkdirSync('output/guide',{recursive:true});
    writeFileSync('output/guide/'+name+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  };
  await send('Page.navigate',{url:base+'/public/select.html?paste=1'});
  await wait(()=>run("!!document.querySelector('#folio-guide:modal')"));
  await shot('first');
  await click('[data-exit]');
  await wait(()=>run("!document.querySelector('#source-editor').hidden"));
  assert.ok(await run("!document.querySelector('#source-editor').hidden && localStorage.getItem('folio:guide:v1')==='1'"));
  await run("document.querySelector('#src').textContent='Keep my draft.'");
  await click('#text-help');
  await resize(320,568);
  for(let i=0;i<11;i++){
    await click('[data-demo]');
    assert.ok(await run(`document.querySelector('.guide-foot span').textContent==='${i+1} / 11' && document.querySelector('.guide-body').scrollWidth<=document.querySelector('.guide-body').clientWidth+1`));
    if(i===2)await shot('narrow');
    await click('[data-next]');
  }
  assert.equal(await run("document.querySelector('#src').textContent"),'Keep my draft.');
  await resize(1440,900);
  await click('#edit-cancel');
  await click('#hist-toggle');
  await click('#hist-gear');
  await click('#guide-replay');
  await click('[data-chapter="3"]');
  await click('[data-prev]');
  assert.ok(await run("document.querySelector('#folio-guide:modal h2').innerText.includes('打印')"));
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await wait(()=>run("!document.querySelector('#folio-guide').open"));
  assert.ok(await run("!document.querySelector('#hist-settings').hidden"));
  await run('window.oldDocument=true');
  await send('Page.reload');
  await wait(()=>run("!window.oldDocument && !!document.querySelector('#folio-guide')"));
  assert.equal(await run("document.querySelector('#folio-guide').open"),false);
  // Let the blank selection's pagehide save finish before seeding the normal benchmark.
  await send('Page.navigate',{url:base+'/public/offline.html'});
  await wait(()=>run("location.pathname.endsWith('/offline.html')"));
  await run("sessionStorage.removeItem('folio:select-draft:v1')");
  console.log('PASS guide, skip, demo, 320px, draft, settings replay, keyboard, reload');
}
