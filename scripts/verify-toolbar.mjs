import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
export async function verify({run,wait,send,sleep}){
  mkdirSync('output/ui-v72',{recursive:true});
  const click=selector=>run(`document.querySelector('${selector}').click()`);
  const shot=async name=>writeFileSync('output/ui-v72/'+name+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  const resize=async(width,height)=>{
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await sleep(370);
  };
  const errors=[];
  const go=async id=>{

    
    await click('.pagenav a[href="/public/'+id+'.html"]');
    await wait(()=>run(`document.body.classList.contains('flow-${id}')`));
    await sleep(370);
  };
  for(const id of ['select','exam','sheet']){
    if(id!=='select')await go(id);
    const actions={select:['#level-face','#basket'],exam:['#stats-btn'],sheet:['#paper-btn']}[id];
    for(const [w,h] of [[1440,900],[940,690],[760,1024],[480,840],[320,600],[800,375]]){
      await resize(w,h);
      const state=await run(`(()=>{
        const rect=el=>el.getBoundingClientRect(), b=rect(document.querySelector('#pagenav')),side=document.documentElement.dataset.tools==='side';
        const btns=[...document.querySelectorAll('[data-tool]')].map(rect);
        const page=rect(document.querySelector((innerWidth>1120?'.flow-select #paper':'.flow-select .stage')+',.flow-exam .paper,.flow-sheet .stage'));
        const inBar=btns.every(r=>r.width>=43&&r.height>=43&&r.left>=b.left-1&&r.right<=b.right+1&&r.top>=b.top-1&&r.bottom<=b.bottom+1);
        const center=side?b.top+b.height/2-innerHeight/2:b.left+b.width/2-innerWidth/2;
        const groups=[...document.querySelectorAll('#pagenav > [data-group]:not([hidden])')].map(rect);
        const length=groups.reduce((n,r)=>n+(side?r.height:r.width),12)+(groups.length-1)*16;
        const fits=document.documentElement.dataset.tools==='split'||Math.abs((side?b.height:b.width)-length)<1;
        const align=Math.abs(center)<1&&fits&&(side?b.right<=page.left:page.bottom<=b.top);
        return [document.documentElement.dataset.tools,btns.length,inBar,align,Math.round(b.height),Math.round(b.width)];
      })()`);
      console.log(id,w,...state);
      if(!state[2]||!state[3])errors.push([id,w,state]);
      if(id==='select'&&[1440,480].includes(w))await shot('view-'+w);
      if(id==='select' && w===1440){
        const target=await run(`(()=>{const r=document.querySelector('.pagenav-home').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
        const surface=()=>run("getComputedStyle(document.querySelector('.pagenav-home')).backgroundColor");
        const idle=await surface();
        await send('Input.dispatchMouseEvent',{type:'mouseMoved',...target});
        await sleep(210);
        assert.notEqual(await surface(),idle);
        await shot('hover');
        await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:0,y:0});
        await sleep(210);
        assert.equal(await surface(),idle);
      }
      for(const trigger of ['#hist-toggle',...actions,'.token-face']){
        await click(trigger);
        await sleep(185);
        const check=await run(`(()=>{
          const panels=document.querySelectorAll('.tool-pop[data-shown]');
          if(panels.length!==1)return 'count='+panels.length;
          const panel=panels[0], rect=panel.getBoundingClientRect(), b=document.querySelector('#pagenav').getBoundingClientRect();
          const ok=rect.width>0&&rect.height>0&&rect.left>=0&&rect.top>=0&&rect.right<=innerWidth+1&&rect.bottom<=innerHeight+1&&(rect.left>=b.right+7||rect.bottom<=b.top-7);
          return ok?'ok':[panel.id,rect.x,rect.y,rect.width,rect.height];
        })()`);
        if(check!=='ok')errors.push([id,w,trigger,check]);
        if(w===480&&trigger==='#paper-btn')await shot('menu');
        if(id==='select'&&w===1440&&trigger==='#level-face')await shot('frequency');
        await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
        if(!await run(`document.activeElement===document.querySelector('${trigger}')&&!document.querySelector('.tool-pop[data-shown]')`))errors.push([id,w,trigger,'Esc']);
      }
    }
  }
  await resize(1440,900);
  await go('select');
  await click('#words li.word');
  assert.ok(await run("document.documentElement.style.getPropertyValue('--focus-tone').includes('--c-')"));
  await click('#hist-toggle');
  await click('.token-face');
  assert.equal(await run("document.querySelectorAll('.tool-pop[data-shown]').length"),1);
  await run('document.body.click()');
  assert.equal(await run("document.querySelectorAll('.tool-pop[data-shown]').length"),0);
  console.log('issues',JSON.stringify(errors));
  assert.deepEqual(errors,[]);
}
