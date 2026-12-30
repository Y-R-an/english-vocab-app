// One capture listener for the persistent workspace. Native panning keeps
// ownership of the pointer; the reading surface has its own range gestures.
const regions='.edit-bar,.tool-strip,#rail-scroll,.tool-pop,.history-list,.hist-set-body,.cost-log,.history,.flow-exam .paper,.preview-surface .stage';
const controls='button,a,[data-tool],[role=button],li[data-kind],.hist-set-row';
export function mountContacts(){
  const html=document.documentElement;
  const recent=new WeakMap(), fading=new WeakMap();
  let scrollFrame=0,near;
  function indicate(el){
    el.setAttribute('data-scrolling','');
    clearTimeout(fading.get(el));
    fading.set(el,setTimeout(()=>el.removeAttribute('data-scrolling'),650));
  }
  document.addEventListener('scroll',e=>{
    if(e.target.matches?.(regions+',#scroll,#src'))indicate(e.target);
  },{capture:true,passive:true});
  document.addEventListener('pointermove',e=>{
    if(e.pointerType!=='mouse'||scrollFrame)return;
    const el=e.target.closest(regions+',#scroll,#src');
    if(!el && !near)return;
    scrollFrame=requestAnimationFrame(()=>{
      scrollFrame=0;
      const box=el?.getBoundingClientRect();
      const next=box && (box.right-e.clientX<12 || box.bottom-e.clientY<10)?el:null;
      if(near!==next){near?.removeAttribute('data-near');near=next;near?.setAttribute('data-near','')}
    });
  },{passive:true});
  document.addEventListener('pointerleave',()=>{near?.removeAttribute('data-near');near=null});
  let contact,blockUntil=0;
  function input(kind){
    if(html.dataset.input===kind)return;
    html.dataset.input=kind;
    document.dispatchEvent(new Event('folio-input'));
  }
  input(matchMedia('(pointer:coarse)').matches?'touch':'mouse');
  function release(){contact?.item?.removeAttribute('data-press')}
  function reject(){
    if(!contact)return;
    release();
    contact.slid=true;
    blockUntil=performance.now()+600;
  }
  function end(){
    if(contact?.slid)blockUntil=performance.now()+600;
    release();
    contact=null;
  }
  const capture={capture:true,passive:true};
  document.addEventListener('scroll',e=>{
    const el=e.target;
    if(!el.matches?.(regions))return;
    recent.set(el,performance.now());
    if(contact && el===contact.region)reject();
  },capture);
  document.addEventListener('pointerdown',e=>{
    if(!e.isPrimary){reject();return}
    end();
    blockUntil=0;
    input(e.pointerType==='mouse'?'mouse':'touch');
    const region=e.target.closest(regions);
    if(e.pointerType==='mouse'||!region||e.button)return;
    const item=e.target.closest(controls);
    contact={region,item,id:e.pointerId,x:e.clientX,y:e.clientY,max:0};
    if(performance.now()-recent.get(region)<90)reject();
    else if(item && !item.matches(':disabled'))item.setAttribute('data-press','');
  },capture);
  function track(e){
    if(!contact||contact.id!==e.pointerId)return;
    const d=contact;
    d.max=Math.max(d.max,Math.hypot(e.clientX-d.x,e.clientY-d.y));
    if(d.max>8)reject();
  }
  document.addEventListener('pointermove',e=>{
    if(e.pointerType==='mouse' && !contact)input('mouse');
    track(e);
  },capture);
  document.addEventListener('pointerup',e=>{
    if(contact?.id!==e.pointerId)return;
    track(e);
    const {item,slid,region}=contact;
    end();
    // Dispatch a plain row tap before iOS can turn it into hover. Leave
    // buttons, links, form fields and their trusted activation to the UA.
    if(!slid && region.id==='rail-scroll' && item?.matches('li[data-kind]') &&
       !e.target.closest('input,textarea,select,[contenteditable],.acts,.rw,.sense-pending,.pos-choice')){
      blockUntil=performance.now()+600;
      item.click();
    }
  },capture);
  document.addEventListener('pointercancel',e=>{if(contact?.id===e.pointerId){reject();end()}},capture);
  window.addEventListener('blur',()=>{reject();end()});
  document.addEventListener('click',e=>{
    if(e.isTrusted && (e.detail || e.pointerType==='touch') && performance.now()<blockUntil){
      e.preventDefault();e.stopImmediatePropagation();
    }
  },true);
}
