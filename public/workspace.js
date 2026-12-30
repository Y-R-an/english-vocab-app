import {mountContacts} from './contact.js';
import {springCurve} from './spring.js';
import {mountGuide} from './guide.js';
import {examReady,approved,reflectApproval} from './approval.js';
// Three independently mountable views. Only the active fragment lives in the document,
// so the existing ID selectors, print styles and native text selection stay intact.
import { STEPS, STEP, stepOf, visit } from './flow.js';
import { mountLight } from './ambient.js';
import { mountPageNav } from './pagenav.js';
import { dismissNotice } from './notice.js';

import {mountToolbar,closeTools,syncToolbar} from './toolbar.js';
const views = new Map(), templates = new Map(), styles = new Map();
const dock = document.querySelector('.dock,.act-dock');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const pageEase=CSS.supports('animation-timing-function','linear(0,1)')
  ? springCurve(.19) : 'cubic-bezier(.18,.86,.23,1.05)';
const css = id => [id, id === 'select' ? 'dock' : 'action-dock'];
let current, sequence = 0;

motion.addEventListener('change',()=>{if(motion.matches)current?.entry?.cancel()});
addEventListener('beforeprint',()=>current?.entry?.cancel());

function loadStyle(name) {
  if (styles.has(name)) return styles.get(name);
  const href = '/public/' + name + '.css';
  // Keep parsed stylesheets resident. Switching link.media can defer a
  // sheet until after the restored view has already been measured.
  const existing = document.querySelector('link[href="'+href+'"]');
  const ready = existing ? (existing.sheet || new Promise((resolve,reject)=>{
    existing.onload=()=>resolve(existing.sheet);
    existing.onerror=reject;
  })) : fetch(href).then(response=>{
    if (!response.ok) throw Error('Missing stylesheet '+name);
    return response.text();
  }).then(text=>{
    const tag=document.createElement('style');
    tag.textContent=text;
    const anchor=STEP[name]?'account':'pagenav';
    document.querySelector('link[href="/public/'+anchor+'.css"]').before(tag);
    tag.sheet.disabled=true;
    return tag.sheet;
  });
  styles.set(name,Promise.resolve(ready).catch(error=>{styles.delete(name);throw error}));
  return styles.get(name);
}

function template(doc, mount, links) {
  const content = document.createDocumentFragment();
  for (const node of doc.body.children) {
    if (!node.matches('script,.workspace-start,.dock,.act-dock')) content.append(document.importNode(node, true));
  }
  const tools = doc.querySelector('.dock,.act-dock');
  return {content, tools:document.importNode(tools,true), title:doc.title, mount, links};
}

async function prepare(id) {
  if (!templates.has(id)) {
    const html = fetch(STEP[id].path).then(r => {
      if (!r.ok) throw Error('Missing view '+id);
      return r.text();
    });
    templates.set(id, Promise.all([html, import('./'+id+'.js'), ...css(id).map(loadStyle)])
      .then(([text, module, ...links]) => {
        const doc = new DOMParser().parseFromString(text,'text/html');
        if (!doc.body.classList.contains('flow-'+id)) throw Error('Invalid view');
        return template(doc,module.mount,links);
      }));
  }
  return templates.get(id);
}

function createView(id, source, initial = false, previousData) {
  const controller = new AbortController();
  const view = {
    id, previousData, signal:controller.signal, links:source.links, title:source.title,
    nodes:initial ? [...document.body.children].filter(n=>n!==dock && n.tagName!=='SCRIPT')
      : [...source.content.cloneNode(true).children],
    tools:source.tools.cloneNode(!initial), fragment:document.createDocumentFragment(),
    get active() { return current === view && !controller.signal.aborted; },
    get(key) {
      return view.active ? document.getElementById(key)
        : view.fragment.getElementById(key) || view.tools.querySelector('#'+CSS.escape(key));
    },
    listen(target,event,fn,options={}) {
      target.addEventListener(event, (...args)=>{ if(view.active) fn(...args); },
        {...options, signal:controller.signal});
    },
    go(url) { if(view.active) return navigate(url); },
    invalidate() { controller.abort(); views.delete(id); },
  };
  views.set(id,view);
  return view;
}

function park(view) {
  closeTools();
  view.leave?.();
  for(const trigger of dock.querySelectorAll('[data-pop][aria-expanded=true]')){
    document.getElementById(trigger.dataset.pop).hidden=true;
    trigger.setAttribute('aria-expanded','false');
  }
  view.drawer.close();
  view.title = document.title;
  view.bounds = [innerWidth,innerHeight];
  view.scroll = view.scrollers.map(el=>el.scrollTop);
  for (const el of view.nodes) view.fragment.append(el);
  for (const el of [...dock.childNodes]) {
    if (!el.matches?.('.token-meter')) view.tools.append(el);
  }
  for (const link of view.links) link.disabled=true;
}

// Fade the viewport edges only where more content is available.
function mountEdges(view, el) {
  let frame=0;
  function update(){
    frame=0;
    if(!view.active || !el.clientHeight)return;
    const remaining=el.scrollHeight-el.clientHeight-el.scrollTop;
    const size=el.id==='rail-scroll'?14:Math.min(32,Math.round(el.clientHeight*.065));
    for(const [key,distance] of [['top',el.scrollTop],['bottom',remaining]]){
      const value=Math.max(0,Math.min(size,Math.floor(distance)))+'px';
      if(el.style.getPropertyValue('--fade-'+key)!==value)el.style.setProperty('--fade-'+key,value);
    }
  }
  const schedule=()=>{if(!frame && view.active)frame=requestAnimationFrame(update)};
  const resize=new ResizeObserver(schedule);
  resize.observe(el);
  for(const child of el.children)resize.observe(child);
  const content=new MutationObserver(schedule);
  content.observe(el,{childList:true,subtree:true,characterData:true});
  view.listen(el,'scroll',schedule,{passive:true});
  view.listen(window,'folio-view',schedule);
  view.signal.addEventListener('abort',()=>{
    resize.disconnect();content.disconnect();cancelAnimationFrame(frame);
  },{once:true});
  schedule();
}

// Rasterize the small feathered silhouette once per size, independent of
// scroll position. A two-row toolbar has straight sides between its corners.
const feather=16;
let footprint;
function toolbarCutout(width,height,radius){
  const key=[width,height,radius].join('/');
  if(footprint?.key===key)return footprint;
  const canvas=document.createElement('canvas');
  canvas.width=Math.ceil(width+2*feather);
  canvas.height=Math.ceil(height+2*feather);
  const ctx=canvas.getContext('2d');
  for(let d=feather;d>=2;d--){
    const x=feather-d,w=width+2*d,h=height+2*d,r=radius+d;
    ctx.beginPath();
    ctx.moveTo(x+r,x);
    ctx.arcTo(x+w,x,x+w,x+h,r);
    ctx.arcTo(x+w,x+h,x,x+h,r);
    ctx.arcTo(x,x+h,x,x,r);
    ctx.arcTo(x,x,x+w,x,r);
    ctx.closePath();
    ctx.globalAlpha=1/(d-1);
    ctx.fill();
  }
  return footprint={key,image:'url("'+canvas.toDataURL()+'")',size:canvas.width+'px '+canvas.height+'px'};
}

function mountToolbarMask(view) {
  const bar=document.getElementById('pagenav');
  let frame=0;
  function update(){
    if(!view.active)return;
    const side=document.documentElement.dataset.tools==='side';
    const b=side?null:bar.getBoundingClientRect();
    const radius=b && Math.min(b.width/2,b.height/2,parseFloat(getComputedStyle(bar).borderTopLeftRadius));
    const boxes=view.scrollers.map(el=>b && el.getBoundingClientRect());
    view.scrollers.forEach((el,i)=>{
      const box=boxes[i];
      const overlaps=box && box.width && box.height && b.width && b.height &&
        box.right>b.left-feather && box.left<b.right+feather &&
        box.bottom>b.top-feather && box.top<b.bottom+feather;
      el.toggleAttribute('data-toolbar-mask',!!overlaps);
      if(!overlaps)return;
      const shape=toolbarCutout(b.width,b.height,radius);
      const set=(key,value)=>{
        if(el.style.getPropertyValue(key)!==value)el.style.setProperty(key,value);
      };
      set('--bar-cutout',shape.image);
      set('--bar-cutout-size',shape.size);
      set('--bar-cutout-position',(b.left-box.left-feather)+'px '+(b.top-box.top-feather)+'px');
    });
  }
  function schedule(){
    if(!frame)frame=requestAnimationFrame(()=>{frame=0;update()});
  }
  // Safari can move a fixed bar without resizing its scroll container.
  const resize=new ResizeObserver(update);
  for(const el of [bar,...view.scrollers])resize.observe(el);
  for(const event of ['resize','pageshow','folio-view'])view.listen(window,event,schedule);
  if(window.visualViewport){
    view.listen(visualViewport,'resize',schedule);
    view.listen(visualViewport,'scroll',schedule);
  }
  view.listen(document,'transitionend',e=>{
    if(e.target===bar || e.target.matches('#paper,#rail,.preview-surface,.flow-exam .scroll'))schedule();
  });
  view.refreshMask=schedule;
  view.signal.addEventListener('abort',()=>{resize.disconnect();cancelAnimationFrame(frame)},{once:true});
}

function show(view, source, initial=false) {
  current = view;
  if (!initial) {
    document.body.className='flow-'+view.id;
    document.title=view.title;
    for (const link of view.links) link.disabled=false;
    document.body.append(...view.nodes);
    dock.id=view.tools.id;
    dock.className=view.tools.className;
    dock.prepend(...view.tools.childNodes);
    mountPageNav({active:view.id});
    syncToolbar();
  }
  if (!view.scrollers) {
    source.mount(view);
    delete view.previousData;
    view.scrollers=[...document.querySelectorAll('#scroll,#rail-scroll,#src,.flow-exam .paper,.flow-sheet .stage')];
    if(view.id!=='sheet')for(const el of view.scrollers)mountEdges(view,el);
  } else {
    visit(view.id);
    view.drawer.activate();
  }
  if(initial)mountPageNav({active:view.id});
  if(view.id!=='sheet' && !view.maskMounted){
    mountToolbarMask(view);
    view.maskMounted=true;
  }
  document.querySelector('.token-ai')?.toggleAttribute('hidden',view.id!=='select');
  reflectApproval();
  window.dispatchEvent(new Event('folio-view'));
  if(view.scroll){
    view.resume?.(innerWidth!==view.bounds[0] || innerHeight!==view.bounds[1]);
    view.scrollers.forEach((el,i)=>{el.scrollTop=view.scroll[i]});
  }
  // Warm only the next template and code. Never mount or start AI speculatively.
  const next=STEPS[STEPS.indexOf(STEP[view.id])+1];
  if(next && !navigator.connection?.saveData){
    const warm=()=>{
      if(!view.active || document.hidden || templates.has(next.id))return;
      prepare(next.id).catch(()=>templates.delete(next.id));
    };
    if(window.requestIdleCallback)requestIdleCallback(warm,{timeout:1200});
    else setTimeout(warm,350);
  }
}

// Measure the visible front sheet, including any unfinished spring. The rear
// sheet spans the entire desk, not just the vocabulary column.
function surfaces(){
  const host=document.querySelector('body > #stage,body > .scroll,body > .preview-surface');
  if(!host)return;
  const split=host.id==='stage';
  const stacked=split && getComputedStyle(host).flexDirection==='column' && getComputedStyle(host).display==='flex';
  const front=split ? document.getElementById('paper') : host;
  const box=front.getBoundingClientRect();
  const back=document.getElementById('fold-paper');
  const {width,height}=(back || host).getBoundingClientRect();
  const alpha=back ? Number(getComputedStyle(back).opacity) : Number(split);
  return {host,front,split,stacked,box,width,height,alpha};
}

function enterPage(from){
  const to=surfaces();
  if(!from?.box.width || !to?.box.width || !from.box.height || !to.box.height)return;
  const {host,front,box,split}=to;
  const dx=from.box.left-box.left, dy=from.box.top-box.top;
  const animations=[];
  const duration=560;
  const play=(el,frames,options={})=>{
    if(el)animations.push(el.animate(frames,{duration,easing:pageEase,...options}));
  };
  // Shared top-left origin. The extra extent is horizontal on a wide
  // desk and vertical when vocabulary sits below the manuscript.
  function morph(el,start,end){
    const sx=start.width/end.width, sy=start.height/end.height;
    play(el,[
      {transformOrigin:'0 0',transform:'translate('+dx+'px,'+dy+'px) scale('+sx+','+sy+')'},
      {transformOrigin:'0 0',transform:'translate(0,0) scale(1,1)'}
    ]);
  }
  const moving=dx || dy || box.width!==from.box.width || box.height!==from.box.height;
  if(moving)morph(front,from.box,box);
  if(dx && document.documentElement.dataset.tools==='side'){
    for(const el of [nav,document.getElementById('toolbar-handle')]){
      play(el,[{translate:dx+'px 0'},{translate:'0px 0'}],{composite:'add'});
    }
  }
  let back;
  if(split || from.split || from.width!==from.box.width || from.height!==from.box.height){
    // A lightweight backing keeps the outgoing rail visible after park()
    // without duplicating the document, its IDs or its scroll containers.
    back=document.createElement('div');
    back.id='fold-paper';
    back.setAttribute('aria-hidden','true');
    back.style.width=to.width+'px';
    back.style.height=to.height+'px';
    back.style.left=(box.left-(parseFloat(host.style.translate)||0))+'px';
    back.style.top=box.top+'px';
    back.style.translate=host.style.translate;
    host.before(back);
    morph(back,from,to);
    play(back,[{opacity:from.alpha},{opacity:Number(split)}],
      {duration:split?170:230,delay:split?0:120,easing:'ease-in-out',fill:'both'});
    if(split){
      const rail=document.getElementById('rail');
      if(to.stacked){
        // Reveal only the part below the moving manuscript. Keeping the
        // list at rest prevents its text showing through translucent paper.
        const covered=Math.max(0,dy+from.box.height-box.height);
        play(rail,[{clipPath:'inset('+covered+'px -16px 0)'},{clipPath:'inset(0 -16px 0)'}]);
      }else{
        const rightDelta=dx+from.width-to.width;
        play(rail,[{opacity:0,transform:'translateX('+rightDelta+'px)'},{opacity:1,transform:'none'}]);
      }
      play(document.getElementById('reading-divider'),[{opacity:0},{opacity:1}]);
    }
  }
  const content=split ? front.querySelector('#scroll') : front.firstElementChild;
  play(content,[{opacity:0,translate:'0 6px'},{opacity:1,translate:'0 0'}],
    {duration:310,delay:moving?85:0,fill:'backwards'});
  const view=current;
  function cancel(){
    if(view.entry?.cancel!==cancel)return;
    view.entry=null;
    window.removeEventListener('resize',cancel);
    back?.remove();
    for(const animation of animations)animation.cancel();
    view.refreshMask?.();
    if(view.active)view.settled?.();
  }
  view.entry={cancel};
  window.addEventListener('resize',cancel,{once:true});
  Promise.all(animations.map(a=>a.finished)).then(cancel,cancel);
}

async function navigate(href, pop=false) {
  const url=new URL(href, location.href);
  const id=stepOf(url.pathname);
  const ticket=++sequence;
  if(id==='sheet' && current.id==='exam'){
    const ready=await current.prepareSheet();
    if(ticket!==sequence)return;
    if(!ready){
      if(pop)history.replaceState({},'',STEP[current.id].path);
      return;
    }
  }
  if(id==='sheet' && !approved()){
    if(pop)history.replaceState({},'',STEP[current.id].path);
    return;
  }
  if(pop && current.id==='select' && id==='exam'){
    history.replaceState({},'',STEP[current.id].path);
    document.querySelector('#pagenav a[href="/public/exam.html"]').click();
    return;
  }
  if (id===current.id) {
    if (pop) current.modeChanged?.();
    return;
  }
  const previous=current;
  try {
    const source=await prepare(id);
    if(ticket!==sequence || (id==='sheet'&&!approved()))return;
    let view=views.get(id);
    if (view?.stale?.()) {
      const data=view.takeEdits?.();
      view.invalidate();
      view=createView(id,source,false,data);
    }
    dismissNotice();
    const from=motion.matches ? null : surfaces();
    previous.entry?.cancel();
    park(previous);
    if (!pop) history.pushState({folio:id},'',url);
    show(view || createView(id,source), source);
    if(from)enterPage(from);
  } catch(error) {
    console.error('Folio view fallback',error);
    if(ticket===sequence){
      if(pop || location.href===url.href)location.replace(url);
      else location.assign(url);
    }
  }
}

const first=stepOf();
if((first==='sheet'&&!approved())||(first==='exam'&&!examReady())){
  location.replace(STEP.select.path);
  await new Promise(()=>{});
}
const [module,...links]=await Promise.all([import('./'+first+'.js'),...css(first).map(loadStyle)]);
document.querySelector('.workspace-start')?.remove();
const source=template(document,module.mount,links);
templates.set(first,source);
show(createView(first,source,true),source,true);
mountLight();
const nav=document.getElementById('pagenav');
mountContacts();
mountToolbar(nav,dock);
mountGuide();
nav.addEventListener('click',e=>{
  const link=e.target.closest('.pagenav-steps a');
  if(!link || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)return;
  if(link.getAttribute('aria-disabled')==='true'){e.preventDefault();return}
  if (link.pathname===STEP[current.id].path) { ++sequence; e.preventDefault(); return; }
  if (current.loading) { e.preventDefault(); return; }
  current.guard?.(e);
  if(e.defaultPrevented)return;
  e.preventDefault();
  navigate(link.href);
});
addEventListener('popstate',()=>navigate(location.href,true));

// Only start on passive surfaces. Selections, horizontal scrollers and controls own their gestures.
let swipe;
document.addEventListener('touchstart',e=>{
  swipe=null;
  if(e.touches.length!==1 || document.querySelector('dialog[open]') || !getSelection()?.isCollapsed ||
     e.target.closest('button,a,textarea,input,select,[contenteditable],#reading-divider,#doc,.unit,.phrase-line,.tool-pop,#pagenav,.custom,.editing'))return;
  for(let el=e.target;el && el!==document.body;el=el.parentElement){
    if(el.scrollWidth>el.clientWidth+1 && /auto|scroll/.test(getComputedStyle(el).overflowX))return;
  }
  const t=e.touches[0];
  swipe={x:t.clientX,y:t.clientY,id:current.id};
},{passive:true});
document.addEventListener('touchmove',e=>{
  if(swipe && (e.touches.length!==1 || Math.abs(e.touches[0].clientY-swipe.y)>32))swipe=null;
},{passive:true});
document.addEventListener('touchcancel',()=>swipe=null);
document.addEventListener('touchend',e=>{
  const start=swipe;swipe=null;
  if(!start || current.id!==start.id || !getSelection()?.isCollapsed || e.defaultPrevented)return;
  const dx=e.changedTouches[0].clientX-start.x;
  if(Math.abs(dx)<72)return;
  const i=STEPS.indexOf(STEP[current.id])+(dx<0?1:-1);
  nav.querySelectorAll('.pagenav-steps a')[i]?.click();
},{passive:true});
