import {popover} from './toolbar.js';
export function mountActionDock(root=document){
  for(const button of root.querySelectorAll('[data-pop]')){
    const panel=document.getElementById(button.dataset.pop);
    const set=open=>{
      panel.hidden=!open;
      button.setAttribute('aria-expanded',String(open));
      popover(button,panel,open,()=>set(false));
    };
    button.setAttribute('aria-expanded','false');
    button.addEventListener('click',()=>set(panel.hidden));
  }
}
