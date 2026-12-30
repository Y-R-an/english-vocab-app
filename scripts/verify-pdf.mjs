import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
export async function verify({run,wait,send,sleep}){
  const go=async id=>{

    
    await run(`document.querySelector('.pagenav a[href="/public/${id}.html"]').click()`);
    await wait(()=>run(`document.body.classList.contains('flow-${id}')`));
    await sleep(220);
  };
  await go('exam');
  await run("document.head.insertAdjacentHTML('beforeend','<style id=late>.page .cols{height:0!important;flex:none!important}</style>')");
  await go('sheet');
  await run("document.querySelector('#seg [data-mode=recite]').click()");
  assert.equal(await run("document.querySelectorAll('#pages .page').length"),1);
  await run("document.getElementById('late').remove()");
  await wait(()=>run("document.querySelector('#colL .sec')?.textContent==='Words'"));
  for(const mode of ['dict','recite']){
    await run(`document.querySelector('#seg [data-mode="${mode}"]').click()`);
    await sleep(120);
    const stats=await run(`[document.querySelectorAll('.cols .ent').length,document.querySelectorAll('#pages .page').length,Array.from(document.querySelectorAll('.cols .col')).every(c=>c.offsetHeight<=c.parentElement.clientHeight+1)]`);
    console.log(mode,stats);
    assert.equal(stats[0],32);assert.ok(stats[2]);
    const pdf=await send('Page.printToPDF',{preferCSSPageSize:true,printBackground:true});
    writeFileSync('tmp/pdfs/'+mode+'.pdf',Buffer.from(pdf.data,'base64'));
  }
  await go('select');
}
