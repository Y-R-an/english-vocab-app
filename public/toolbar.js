import {advanceSpring,springCurve} from './spring.js';
// One layout owner for all views. Actions retain their original DOM and handlers.
const root = document.documentElement;
let bar, strip, active, frame;
const coarse = matchMedia('(pointer:coarse)');
const groups = [
  ['global','.tool-global','.hist-toggle,.pagenav-home'],
  ['navigation','.pagenav-steps','.pagenav-link'],
  ['actions','.dock,.act-dock','.dock-face,.dock-btn,.act-pill,.token-face'],
];
const gap=10;
function pixels(style,name){return parseFloat(style.getPropertyValue(name)) || 0}
function place(){
  if(!active)return;
  const {button,panel}=active;
  if(!button.isConnected || !panel.isConnected)return;
  const bounds=bar.getBoundingClientRect(), anchor=button.getBoundingClientRect();
  const side=root.dataset.tools==='side';
  const vp=window.visualViewport;
  const style=getComputedStyle(bar);
  const xMin=vp?.offsetLeft||0,yMin=vp?.offsetTop||0;
  const left=xMin+8+pixels(style,'--safe-l'),top=yMin+8+pixels(style,'--safe-t');
  const right=xMin+(vp?.width||innerWidth)-8-pixels(style,'--safe-r');
  const bottom=yMin+(vp?.height||innerHeight)-8-pixels(style,'--safe-b');
  const x0=side?Math.max(left,bounds.right+gap):left;
  const y1=side?bottom:Math.min(bottom,bounds.top-gap);
  panel.style.setProperty('--pop-w',Math.max(0,right-x0)+'px');
  panel.style.setProperty('--pop-h',Math.max(0,y1-top)+'px');
  const w=panel.offsetWidth,h=panel.offsetHeight;
  const cx=anchor.left+anchor.width/2, cy=anchor.top+anchor.height/2;
  // Large panels stay put while their contents change. Smaller ones point
  // directly at the trigger, even when clamped against a viewport edge.
  const large=panel.dataset.menuSize==='large';
  const x=side ? x0 : Math.max(left,Math.min((large?bounds.left+bounds.width/2:cx)-w/2,right-w));
  const y=side ? Math.max(top,Math.min((large?bounds.top+bounds.height/2:cy)-h/2,bottom-h)) : y1-h;
  panel.style.setProperty('--pop-x',x+'px');
  panel.style.setProperty('--pop-y',y+'px');
  const pivot=(v,size)=>Math.max(0,Math.min(size,v))+'px';
  panel.style.transformOrigin=side ? 'left '+pivot(cy-y,h) : pivot(cx-x,w)+' bottom';
}
const observer=new ResizeObserver(()=>place());
export function popover(button,panel,open,close){
  panel.classList.add('tool-pop');
  panel.dataset.menuSize ||= panel.id==='basket-pop' ? 'small'
    : ['history','paper-pop'].includes(panel.id) ? 'large' : 'medium';
  if(!open){
    panel.removeAttribute('data-shown');
    if(active?.button===button){active=null;observer.disconnect()}
    return;
  }
  if(active && active.button!==button)active.close();
  active={button,panel,close};
  panel.dataset.shown='';
  place();
  document.dispatchEvent(new CustomEvent('folio-menu',{detail:button}));
  observer.observe(panel);
  observer.observe(bar);
}
export function closeTools(){active?.close()}
const reduced=matchMedia('(prefers-reduced-motion:reduce)');
let refreshMotion, cursor, dividers, lastMode, meterMotion;
function decorate(name){
  const node=document.createElement('i');
  node.className=name;
  node.setAttribute('aria-hidden','true');
  bar.prepend(node);
  return node;
}
function align(mode){
  const b=bar.getBoundingClientRect();
  // Measure at rest, then move each group around the capsule's common centre.
  const morph=bar.hasAttribute('data-morph');
  if(morph)bar.removeAttribute('data-morph');
  const hosts=[...strip.querySelectorAll(':scope > [data-group]:not([hidden])')];
  const boxes=hosts.map(el=>el.getBoundingClientRect());
  const selected=bar.querySelector('[aria-current=page]').getBoundingClientRect();
  function centre(el,x,y){
    el.style.setProperty('--dx',(b.left+b.width/2-x)+'px');
    el.style.setProperty('--dy',(b.top+b.height/2-y)+'px');
  }
  boxes.forEach((r,i)=>centre(hosts[i],r.left+r.width/2,r.top+r.height/2));
  function move(el,x,y){
    // Absolute decorations already carry their destination in transform.
    // Scale that translation around the bar centre exactly once.
    centre(el,b.left-strip.scrollLeft,b.top-strip.scrollTop);
    el.style.transitionDuration=lastMode===mode?'':'0s';
    el.style.transform='translate3d('+(x-b.left+strip.scrollLeft)+'px,'+(y-b.top+strip.scrollTop)+'px,0) translate(-50%,-50%)';
  }
  move(cursor,selected.left+selected.width/2,selected.top+selected.height/2);
  dividers.forEach((line,i)=>{
    const first=boxes[i], second=boxes[i+1];
    line.hidden=!second;
    if(!second)return;
    const across=mode==='side';
    line.classList.toggle('across',across);
    if(across)move(line,b.left+b.width/2,(first.bottom+second.top)/2);
    else move(line,(first.right+second.left)/2,first.top+first.height/2);
  });
  if(morph)bar.setAttribute('data-morph','');
  lastMode=mode;
}
export function syncToolbar(){
  cancelAnimationFrame(frame);
  const growing=layout();
  if(reduced.matches)return;
  const dy=root.dataset.tools==='side'?7:0;
  const buttons=bar.querySelectorAll('[data-group=actions] [data-tool]:not(.token-face,[hidden])');
  buttons.forEach((button,i)=>{
    // Reveal new slots only once the moving meter has cleared them.
    const delay=growing?Math.max(0,155-(buttons.length-1-i)*48):i*18;
    button.animate([{opacity:0,translate:(dy-7)+'px '+(-dy)+'px'},{opacity:1,translate:'0 0'}],
      {duration:165,delay,fill:'backwards',easing:'cubic-bezier(.2,.7,.3,1)'});
  });
}
function layout(){
  frame=0;
  const counts=groups.map(([group,selector,items])=>{
    const host=bar.querySelector(selector);
    const buttons=[...host.querySelectorAll(items)].filter(el=>!el.hidden && (el.parentElement===host || !el.parentElement.hidden));
    if(host.hidden!==!buttons.length)host.hidden=!buttons.length;
    if(host.dataset.group!==group)host.dataset.group=group;
    buttons.forEach((button,i)=>{
      button.dataset.tool ||= button.id||button.pathname||'meter';
      if(button.dataset.priority!==String(i))button.dataset.priority=i;
    });
    return buttons.length;
  });
  const style=getComputedStyle(bar);
  const unit=name=>pixels(style,name);
  const side=innerWidth>innerHeight;
  const compact=side && innerHeight<=510;
  const symmetric=compact && innerHeight>=375;
  const safe=unit('--safe-t')+unit('--safe-b');
  const available=innerHeight-(symmetric?2*Math.max(unit('--safe-t'),unit('--safe-b')):safe)-16;
  const spacing=unit('--tool-gap'), pad=unit('--tool-pad'), divider=unit('--group-gap');
  // Preserve tap targets. Scroll the buttons inside the stationary capsule.
  const size=44;
  bar.style.setProperty('--tool-size',size+'px');
  const shift=compact ? (size+2*pad+unit('--paper-gap'))/2 : 30;
  root.style.setProperty('--open-shift',shift+'px');
  const span=n=>n?size*n+spacing*(n-1):0;
  const lengths=counts.map(span);
  const [global,nav,actions]=lengths;
  const row=global+nav+actions+2*pad+divider*(lengths.filter(Boolean).length-1);
  const width=innerWidth-2*unit('--tool-edge')-unit('--safe-l')-unit('--safe-r');
  const mode=side?'side':'bottom';
  // Keep the initial and final slots whole at the rounded ends.
  let length=row;
  const limit=side?available:width;
  if(row>limit){
    let used=2*pad;
    for(const count of counts){
      for(let i=0;i<count;i++){
        const next=used+size+(i?spacing:used>2*pad?divider:0);
        if(next>limit)break;
        used=next;
      }
    }
    length=used>2*pad?used:limit;
  }
  const oldLength=parseFloat(bar.style.getPropertyValue('--bar-length'));
  const changed=lastMode!==mode;
  const moving=!changed && row<=limit && oldLength!==length && !reduced.matches;
  const delta=moving?(bar.getBoundingClientRect()[side?'height':'width']-length)/2:0;
  if(changed || moving)meterMotion?.cancel();
  if(changed){
    bar.style.transition='none';
    root.dataset.tools=mode;
    strip.scrollTop=strip.scrollLeft=0;
  }
  bar.style.setProperty('--bar-length',length+'px');
  root.style.setProperty('--bar-height',(size+2*pad)+'px');
  refreshMotion?.(shift);
  align(mode);
  if(changed)bar.style.removeProperty('transition');
  // The last button follows the moving cap while the other actions fade in.
  if(moving){
    meterMotion=bar.querySelector('.token-face').animate([
      {translate:side?'0 '+delta+'px':delta+'px 0'}, {translate:'0 0'}
    ],{duration:320,easing:'cubic-bezier(.2,.7,.3,1)'});
  }
  place();
  return delta<0;
}
function schedule(){
  if(!frame)frame=requestAnimationFrame(layout);
}
// Keep the shared nav mounted and measurable, including while it is tucked away.
function mountAutoHide(nav){
  const handle=document.createElement('button');
  handle.type='button';
  handle.id='toolbar-handle';
  handle.setAttribute('aria-label','展开底部工具栏');
  handle.setAttribute('aria-controls',nav.id);
  nav.before(handle);
  let timer, over=false, keyboard=false, mobile=coarse.matches;
  const idle=2800;
  let target=1, last=0, raf=0, panel;
  // Unit mass. Use perceptual duration and bounce to tune each response.
  // Keep both position and velocity when an interaction reverses in flight.
  function springAxis(openTime,openBounce,closeTime,closeBounce){
    const axis={x:1,v:0};
    axis.advance=dt=>{
      advanceSpring(axis,target,dt,target?openTime:closeTime,target?openBounce:closeBounce);
      if(reduced.matches || (Math.abs(axis.x-target)<.0005 && Math.abs(axis.v)<.01)){
        axis.x=target;
        axis.v=0;
      }
    };
    return axis;
  }
  const length=springAxis(.39,.29,.43,.21);
  const breadth=springAxis(.31,.20,.37,.16);
  const paper=springAxis(.44,.15,.46,.14);
  const axes=[length,breadth,paper];
  let shift=30;
  function paint(){
    const t=Math.max(0,Math.min(1,(length.x-.30)/.65));
    nav.style.setProperty('--fold',1-length.x);
    nav.style.setProperty('--narrow',1-breadth.x);
    nav.style.setProperty('--icons',t*t*(3-2*t));
    nav.toggleAttribute('data-morph',length.x!==1 || breadth.x!==1);
    const offset=root.dataset.tools==='side' ? shift*paper.x : 0;
    nav.style.setProperty('--paper-shift',offset+'px');
    if(panel)panel.style.translate=offset ? offset+'px 0' : '';
    const backing=document.getElementById('fold-paper');
    if(backing && panel)backing.style.translate=panel.style.translate;
  }
  function step(now){
    raf=0;
    const dt=Math.max(0,(now-last)/1000);
    last=now;
    for(const axis of axes)axis.advance(dt);
    if(axes.some(axis=>axis.x!==target || axis.v!==0))raf=requestAnimationFrame(step);
    paint();
  }
  function spring(to){
    target=to;
    if(!raf){
      last=performance.now();
      step(last);
    }
  }
  // The paper's layout edge excludes both the spring and page-entry transforms.
  // Re-measure on layout changes only, never in the spring's frame loop.
  function anchor(){
    if(!panel || root.dataset.tools!=='side')return;
    const left=panel.offsetLeft+'px';
    if(nav.style.getPropertyValue('--paper-left')===left)return;
    nav.style.setProperty('--paper-left',left);
    handle.style.setProperty('--paper-left',left);
    if(active)place();
  }
  const paperObserver=new ResizeObserver(anchor);
  refreshMotion=(distance=shift)=>{
    shift=distance;
    const next=document.querySelector('body > #stage,body > .scroll,body > .preview-surface');
    if(next!==panel){
      paperObserver.disconnect();
      panel=next;
      if(panel)paperObserver.observe(panel);
    }
    anchor();
    handle.setAttribute('aria-label',root.dataset.tools==='side'?'展开左侧工具栏':'展开底部工具栏');
    paint();
  };
  let editing=false;
  function collapse(){
    clearTimeout(timer);
    if(!target || (!editing && (active || document.querySelector('#folio-guide[open]'))))return;
    align(lastMode);
    root.setAttribute('data-tools-idle','');
    spring(0);
  }
  function arm(){
    clearTimeout(timer);
    if(root.hasAttribute('data-practice') || !target || mobile || over || active || gesture ||
       (keyboard && nav.contains(document.activeElement)))return;
    timer=setTimeout(collapse,idle);
  }
  function wake(){
    if(editing)return;
    if(!target){
      root.removeAttribute('data-tools-idle');
      spring(1);
    }
    arm();
  }
  function modeChanged(){
    mobile=coarse.matches;
    over=false;
    if(mobile)wake();
    else arm();
  }
  coarse.addEventListener('change',modeChanged);
  handle.addEventListener('pointermove',e=>{
    if(e.pointerType==='mouse' && !e.buttons)wake();
  });
  handle.addEventListener('click',e=>{
    wake();
    if(!e.detail)nav.querySelector('[aria-current=page]')?.focus({preventScroll:true});
  });
  nav.addEventListener('pointerenter',e=>{
    if(e.pointerType==='mouse'){over=true;arm()}
  });
  nav.addEventListener('pointerleave',e=>{
    if(e.pointerType==='mouse'){over=false;arm()}
  });
  // Recognize a swipe on the toolbar only. Do not steal scrolling in menus.
  let gesture=null, swallow=false;
  nav.addEventListener('pointerdown',e=>{
    keyboard=false;
    swallow=false;
    if(e.pointerType==='touch' && e.isPrimary && !e.target.closest('.tool-pop')){
      mobile=true;
      gesture={id:e.pointerId,x:e.clientX,y:e.clientY,side:root.dataset.tools==='side'};
    }
    arm();
  });
  nav.addEventListener('pointerup',e=>{
    if(gesture?.id!==e.pointerId)return;
    const {x,y,side}=gesture;
    gesture=null;
    const travel=side?x-e.clientX:e.clientY-y;
    const cross=side?e.clientY-y:e.clientX-x;
    if(travel>=26 && travel>1.35*Math.abs(cross)){
      swallow=true;
      closeTools();
      collapse();
    }
  });
  nav.addEventListener('pointercancel',()=>{gesture=null;arm()});
  nav.addEventListener('click',e=>{
    if(swallow && e.detail){
      e.preventDefault();
      e.stopImmediatePropagation();
      swallow=false;
    }
  },true);
  nav.addEventListener('focusin',()=>{if(keyboard)wake()});
  nav.addEventListener('focusout',()=>queueMicrotask(arm));
  nav.addEventListener('keydown',()=>{keyboard=true;wake()});
  document.addEventListener('keydown',e=>{if(e.key==='Tab')keyboard=true},true);
  document.addEventListener('pointerdown',()=>{keyboard=false},true);
  const observe=new MutationObserver(arm);
  observe.observe(nav,{subtree:true,attributes:true,attributeFilter:['data-shown','aria-expanded']});
  document.addEventListener('close',e=>{if(e.target.id==='folio-guide')arm()},true);
  // The editor owns navigation until its draft is accepted or cancelled.
  // Keyboard visibility alone must never unlock the handle.
  function syncEditor(){
    const next=!!document.querySelector('body.flow-select #stage[data-editing]');
    if(next===editing)return;
    editing=next;
    over=keyboard=swallow=false;
    gesture=null;
    if(editing)closeTools();
    nav.inert=editing;
    handle.disabled=editing;
    if(editing)collapse();
    else wake();
  }
  window.addEventListener('folio-practice',()=>root.hasAttribute('data-practice')?wake():arm());
  window.addEventListener('folio-editor',syncEditor);
  window.addEventListener('folio-view',()=>{refreshMotion();syncEditor();arm()});
  // An initial desktop load and a view switch must never summon the rail.
  if(!mobile){
    target=0;
    for(const axis of axes)axis.x=0;
    root.setAttribute('data-tools-idle','');
  }
}

export function mountToolbar(nav,dock){
  bar=nav;
  if(CSS.supports('animation-timing-function','linear(0,1)')){
    root.style.setProperty('--spring-panel',springCurve(.21));
    root.style.setProperty('--spring-control',springCurve(.27));
  }
  const global=document.createElement('div');
  global.className='tool-global';
  global.setAttribute('role','group');
  global.setAttribute('aria-label','全局操作');
  global.append(nav.querySelector('.pagenav-home'),nav.querySelector('#hist-toggle'));
  nav.prepend(global);
  nav.append(dock);
  dock.setAttribute('role','group');
  nav.setAttribute('aria-label','学习工作区');
  dividers=[decorate('tool-divider'),decorate('tool-divider')].reverse();
  cursor=decorate('tool-cursor');
  // Only the strip scrolls. The capsule and popovers stay viewport anchored.
  strip=document.createElement('div');
  strip.className='tool-strip';
  strip.append(...nav.childNodes);
  nav.append(strip);
  let thumbFrame=0;
  strip.addEventListener('scroll',()=>{
    if(thumbFrame)return;
    thumbFrame=requestAnimationFrame(()=>{
      thumbFrame=0;
      const side=lastMode==='side';
      const size=side?strip.clientHeight:strip.clientWidth;
      const total=side?strip.scrollHeight:strip.scrollWidth;
      const offset=side?strip.scrollTop:strip.scrollLeft;
      const track=size-48;
      const thumb=total>size?Math.max(14,track*size/total):0;
      const fraction=Math.min(1,Math.max(0,offset/Math.max(1,total-size)));
      nav.style.setProperty('--track-size',thumb+'px');
      nav.style.setProperty('--track-at',(24+(track-thumb)*fraction)+'px');
      if(active)place();
    });
  },{passive:true});
  mountAutoHide(nav);
  layout();

  const changes=new MutationObserver(records=>{
    if(records.some(r=>r.target.matches('[data-group],.dock-item,.act-slot,[data-tool]')))schedule();
  });
  changes.observe(nav,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden']});
  nav.addEventListener('transitionend',e=>{
    if(e.target===nav && (e.propertyName==='height' || e.propertyName==='width'))align(lastMode);
  });
  addEventListener('resize',schedule,{passive:true});
  visualViewport?.addEventListener('resize',schedule);
  visualViewport?.addEventListener('scroll',schedule);
  coarse.addEventListener('change',schedule);
  const outside=e=>{
    if(active?.panel.id==='history' && bar.contains(e.target) && !active.button.contains(e.target))closeTools();
    if(!active || active.panel.contains(e.target) || active.button.contains(e.target) ||
       e.target.closest('dialog:modal') || active.panel.id==='history')return;
    closeTools();
  };
  document.addEventListener('pointerdown',outside,true);
  document.addEventListener('click',outside,true);
  document.addEventListener('keydown',e=>{
    if(!active || document.querySelector('dialog:modal'))return;
    const {button,panel}=active;
    if(e.key==='Escape'){
      if(panel.id==='history' && document.body.classList.contains('hist-settings'))return;
      e.preventDefault();
      closeTools();
      button.focus({preventScroll:true});
    }else if(e.key==='Tab' && !e.shiftKey && e.target===button){
      const first=panel.querySelector('button:not(:disabled):not([hidden]),input:not(:disabled),a[href],[tabindex="0"]');
      if(first){e.preventDefault();first.focus()}
    }
  },true);
}
