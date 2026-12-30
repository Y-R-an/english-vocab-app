// Only plain text and a paragraph style per block leave the editor.
export function mountSourceEditor(root, bar, signal) {
  // The floating controls can wrap or grow when Undo appears.
  const size = new ResizeObserver(() => {
    if (bar.offsetHeight) root.style.setProperty('--bar-height', bar.offsetHeight + 'px');
  });
  size.observe(bar);
  signal.addEventListener('abort', () => size.disconnect(), {once:true});
  const tags = ['DIV','H1','H2'];
  const selection = () => window.getSelection();
  function current() {
    const el = selection()?.anchorNode;
    const block = (el?.nodeType === 1 ? el : el?.parentElement)?.closest('div,h1,h2,p');
    return block && root.contains(block) && block !== root ? block : null;
  }
  function sync() {
    const level = Math.max(0,tags.indexOf(current()?.tagName));
    for (const btn of bar.querySelectorAll('[data-level]'))
      btn.setAttribute('aria-pressed',String(Number(btn.dataset.level) === level));
  }
  function read() {
    const rows = [];
    let inline = '';
    function push(text,level=0) {
      for(const line of text.replace(/\u00a0/g,' ').replace(/\r\n?/g,'\n').split('\n'))
        rows.push({text:line.trim(), level});
    }
    for(const child of root.childNodes) {
      if (child.nodeType===1 && child.matches('div,p,h1,h2')) {
        if(inline) {push(inline);inline=''}
        push(child.textContent ? child.innerText.replace(/\n$/,'') : '', Math.max(0,tags.indexOf(child.tagName)));
      } else if(child.nodeName==='BR') {
        push(inline); inline='';
      } else inline+=child.textContent;
    }
    if(inline)push(inline);
    const styles=[], parts=[];
    let gap=0;
    for(const row of rows) {
      if(!row.text){gap++;continue}
      if(parts.length)parts.push('\n'.repeat(2+gap));
      parts.push(row.text);
      styles.push(row.level);
      gap=0;
    }
    return {text:parts.join(''),styles};
  }
  function write(text,styles=[]) {
    const blocks=[];
    let i=0;
    for(const part of text.split(/(\n{2,})/)) {
      if(part.startsWith('\n\n')) {
        for(let j=2;j<part.length;j++)blocks.push(document.createElement('div'));
        continue;
      }
      for(const line of part.split('\n')) {
        const el=document.createElement(tags[styles[i++]] || 'div');
        el.textContent=line;
        blocks.push(el);
      }
    }
    for(const el of blocks)if(!el.textContent)el.append(document.createElement('br'));
    root.replaceChildren(...blocks);
    sync();
  }
  // Use the browser editing transaction so keyboard undo covers formatting and paste.
  bar.addEventListener('mousedown',e=>{if(e.target.closest('[data-level]'))e.preventDefault()});
  bar.addEventListener('click',e=>{
    const btn=e.target.closest('[data-level]');
    if(!btn || root.contentEditable!=='true')return;
    root.focus();
    document.execCommand('formatBlock',false,tags[btn.dataset.level].toLowerCase());
    sync();
  });
  root.addEventListener('paste',e=>{
    e.preventDefault();
    const text=e.clipboardData.getData('text/plain').replace(/\r\n?/g,'\n');
    if(text)document.execCommand('insertText',false,text);
  });
  root.addEventListener('drop',e=>e.preventDefault());
  root.addEventListener('beforeinput',e=>{
    if(e.inputType==='insertLineBreak' || (e.inputType==='insertParagraph' && /^H[12]$/.test(current()?.tagName))){
      e.preventDefault();
      document.execCommand('insertParagraph');
      document.execCommand('formatBlock',false,'div');
    }
  });
  for(const event of ['input','keyup','pointerup','focus'])root.addEventListener(event,sync);
  return {read,write};
}
