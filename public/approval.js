// A tab owns one current selection. A saved sheet alone is not an approval.
const key='folio:approval:v1';
let state;
try {state=JSON.parse(sessionStorage.getItem(key))}catch{}
export function approved(){
  if(!state){
    try{
      const legacy=JSON.parse(sessionStorage.getItem('sheet-v1'));
      return !!legacy && (!!legacy.historyId || Array.isArray(legacy.marks));
    }catch{return false}
  }
  return !!state.id && !!state.approved;
}
export function reflectApproval(){
  const link=document.querySelector('.pagenav-steps a[href="/public/sheet.html"]');
  if(!link)return;
  const enabled=document.body.classList.contains('flow-exam')||approved();
  link.setAttribute('aria-disabled',String(!enabled));
  link.title=enabled?'生成清单':'请先进入考查页';
}
export function approval(id,signature,confirmed=false){
  if(state?.id===id && state.signature===signature && !confirmed){reflectApproval();return}
  state={id,signature,approved:confirmed};
  try {sessionStorage.setItem(key,JSON.stringify(state))}catch{state.approved=false}
  reflectApproval();
}
export function revoke(){
  if(!state){approval('legacy',null);return}
  if(!state.approved)return;
  state.prepared=true;
  state.approved=false;
  sessionStorage.setItem(key,JSON.stringify(state));
  reflectApproval();
}
export function confirmSelection(id){
  approval(id,state?.id===id?state.signature:null,true);
}

export function prepareExam(id){
  if(!state||state.id!==id)approval(id,null);
  state.prepared=true;
  sessionStorage.setItem(key,JSON.stringify(state));
}
export function examReady(){return !state||state.prepared||state.approved}
