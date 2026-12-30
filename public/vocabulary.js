import {normalizePos} from '../src/word-pos.js';
const now=()=>Date.now();
const key=(pos,text)=>JSON.stringify([normalizePos(pos)||pos,text.trim()]);
export function sense(pos,definition,source='manual',occurrenceIds=[]){
  const time=now();
  return {senseId:crypto.randomUUID(),pos:normalizePos(pos)||pos,definition,isContextual:!!occurrenceIds.length,source,occurrenceIds,createdAt:time,updatedAt:time};
}
// Existing meanings keep their identities. Context membership is recomputed from the
// occurrence records and never inferred from the order of a dictionary entry.
export function collect(w,current,lines=[]){
  const active=w.gi??w.gis[0], known=w.knowledge||[], old=new Map(known.map(s=>[key(s.pos,s.definition),s]));
  const result=new Map();
  function add(pos,text,source,gi){
    if(!text?.trim())return;
    const k=key(pos,text);
    if(w.removed?.includes(k) && gi==null)return;
    const prior=old.get(k);
    if(!result.has(k))result.set(k,prior?{...prior,isContextual:false,occurrenceIds:[]}:sense(pos,text,source));
    const entry=result.get(k);
    if(gi!=null){
      entry.isContextual=true;
      if(!entry.occurrenceIds.includes(gi))entry.occurrenceIds.push(gi);
      if(gi===active || entry.source==='dictionary')entry.source=source;
    }
  }
  if(current.source && active!=null)add(current.pos,current.items[0],current.source,active);
  for(const gi of w.gis){
    const s=w.occurrenceSenses?.[gi];
    if(gi!==active && s)add(s.pos,s.items[0],s.source,gi);
  }
  for(const s of known)if(!s.isContextual||s.source==='manual')add(s.pos,s.definition,s.source);
  if(w.curated)return [...result.values()];
  for(const text of current.items)add(current.pos,text,current.source==='manual'?'manual':'dictionary');
  for(const line of lines)for(const text of line.items.slice(0,line.common?undefined:3))add(line.pos,text,'dictionary');
  return [...result.values()];
}
export function hydrate(w){
  const prior=w.knowledge||[];
  const list=w.senses||w.items?.map((t,i)=>({t,on:w.on?.[i]!==false}))||[];
  w.knowledge=list.map((s,i)=>{
    const old=prior.find(x=>x.senseId===s.senseId)||(!s.senseId && !list.some(v=>v.senseId===prior[i]?.senseId && v.senseId)?prior[i]:null);
    const same=old?.definition===s.t;
    const v=same?old:old?{...old,definition:s.t,source:'manual',updatedAt:now()}:sense(w.pos||w.abbr,s.t,w.contextSource||'dictionary',i===0 && w.contextSource && w.gi!=null?[w.gi]:[]);
    s.senseId=v.senseId;
    return v;
  });
  return w.knowledge;
}
export function matches(s,{pos=[],text='',kind='all'}={}){
  return (!pos.length||pos.includes(s.pos)) && s.definition.toLowerCase().includes(text.trim().toLowerCase()) &&
    (kind==='all'||s.isContextual===(kind==='context'));
}
export function filters(host,words,change,apply){
  const state={pos:[],text:'',kind:'all'};
  host.className='word-filter';
  host.innerHTML='<input type="search" placeholder="搜索释义" aria-label="搜索释义"><select aria-label="语境筛选"><option value="all">全部义项</option><option value="context">语境义</option><option value="other">其他词义</option></select><span></span>';
  const container=host.querySelector('span');
  function refresh(){
    const all=[...new Set(words.flatMap(w=>w.knowledge.map(s=>s.pos)).filter(Boolean))];
    state.pos=state.pos.filter(p=>all.includes(p));
    container.replaceChildren(...all.map(pos=>{
      const b=document.createElement('button');
      b.type='button';b.textContent=pos+'.';b.setAttribute('aria-pressed',String(state.pos.includes(pos)));
      b.onclick=()=>{state.pos=state.pos.includes(pos)?state.pos.filter(p=>p!==pos):[...state.pos,pos];refresh();change()};
      return b;
    }));
  }
  refresh();
  const input=host.querySelector('input'),select=host.querySelector('select');
  input.oninput=()=>{state.text=input.value;change()};
  select.onchange=()=>{state.kind=select.value;change()};
  if(apply){
    for(const [label,fn] of [['仅收录语境义',s=>s.isContextual],['收录筛选结果',s=>matches(s,state)]]){
      const b=document.createElement('button');b.textContent=label;b.type='button';b.onclick=()=>apply(fn);host.append(b);
    }
  }
  return {refresh,test:s=>matches(s,state),active:()=>state.pos.length||state.text||state.kind!=='all'};
}
export function manage(w,save){
  const dlg=document.createElement('dialog');
  dlg.className='vocab-dialog';
  dlg.innerHTML='<h3></h3><div class="groups"></div><div><input aria-label="新词性" placeholder="新词性，如 adj." size="13"><button>添加词性</button></div><p role="status"></p><footer><button>取消</button><button>保存修改</button></footer>';
  dlg.querySelector('h3').textContent=w.base+' · 管理词义';
  const [add,cancel,ok]=dlg.querySelectorAll('button'),input=dlg.querySelector('input'),groups=dlg.querySelector('.groups'),status=dlg.querySelector('p');
  const rows=structuredClone(w.knowledge);
  function draw(){
    groups.replaceChildren();
    for(const pos of new Set(rows.map(r=>r.pos))){
      const group=document.createElement('section');
      group.innerHTML='<input aria-label="词性" size="7"><button>＋ 义项</button><button>删除词性</button>';
      const p=group.querySelector('input'),[plus,del]=group.querySelectorAll('button');
      p.value=pos;
      const members=rows.filter(s=>s.pos===pos);
      p.onchange=()=>{for(const r of members)r.pos=normalizePos(p.value)||p.value.trim();draw()};
      plus.onclick=()=>{rows.push(sense(pos,''));draw()};
      del.onclick=()=>{if(confirm('删除该词性及关联的 '+members.length+' 个义项？')){for(const s of members)rows.splice(rows.indexOf(s),1);draw()}};
      for(const r of members){
        const line=document.createElement('div');
        line.innerHTML='<small></small><input aria-label="释义"><button aria-label="删除义项">×</button>';
        line.querySelector('small').textContent=r.isContextual?'语境':'常用';
        const t=line.querySelector('input');t.value=r.definition;t.oninput=()=>r.definition=t.value;
        line.querySelector('button').onclick=()=>{rows.splice(rows.indexOf(r),1);draw()};
        group.append(line);
      }
      groups.append(group);
    }
  }
  add.onclick=()=>{const pos=normalizePos(input.value)||input.value.trim();if(pos){rows.push(sense(pos,''));input.value='';draw()}};
  cancel.onclick=()=>dlg.close();
  ok.onclick=()=>{
    if(!rows.length||rows.some(s=>!s.pos||!s.definition.trim())){status.textContent='请保留至少一个完整义项，并填写词性与释义。';return}
    for(const r of rows){
      const old=w.knowledge.find(s=>s.senseId===r.senseId);
      r.definition=r.definition.trim();
      if(old && (old.pos!==r.pos||old.definition!==r.definition)){r.source='manual';r.updatedAt=now()}
    }
    save(rows);dlg.close();
  };
  dlg.onclose=()=>dlg.remove();draw();document.body.append(dlg);dlg.showModal();
}
export function pushVersion(history,previous,next,source){
  const cursor=history?.cursor??0;
  const versions=history?.versions.slice(0,cursor+1)||[{data:structuredClone(previous),source:previous.source||'original',time:now()}];
  versions.push({data:structuredClone(next),source,time:now()});
  return {versions,cursor:versions.length-1};
}
export function moveVersion(history,delta){
  if(!history?.versions[history.cursor+delta])return null;
  history.cursor+=delta;
  return structuredClone(history.versions[history.cursor].data);
}

export function curate(w){
  w.curated=true;
  w.occurrenceSenses={};
  for(const s of w.knowledge)for(const gi of s.occurrenceIds){
    w.occurrenceSenses[gi]={pos:s.pos,abbr:s.pos+'.',items:[s.definition],source:'manual'};
  }
  const first=w.occurrenceSenses[w.gi]||w.knowledge[0];
  if(first){w.pos=first.pos;w.abbr=w.pos+'.';w.contextPending=false;w.contextSource='manual'}
}

// Display order is independent of the stored order used for exam marks.
export function senseGroups(senses,active){
  const groups=new Map();
  for(const s of senses){
    const pos=normalizePos(s.pos)||s.pos||'';
    if(!groups.has(pos))groups.set(pos,new Map());
    const entries=groups.get(pos),key=s.definition.trim().normalize('NFC');
    if(!key)continue;
    const prev=entries.get(key);
    if(!prev)entries.set(key,{...s,definition:key});
    else if(s.isContextual){
      prev.isContextual=true;
      prev.occurrenceIds=[...new Set([...prev.occurrenceIds,...s.occurrenceIds])];
    }
  }
  const rank=s=>!s.isContextual?2:s.occurrenceIds.includes(active)?0:1;
  return [...groups].map(([pos,entries])=>({
    pos,rows:[...entries.values()].sort((a,b)=>rank(a)-rank(b))
  })).filter(g=>g.rows.length).sort((a,b)=>rank(a.rows[0])-rank(b.rows[0]));
}

// Only the selected POS is editable. Keep all other rows and IDs intact.
export function editPos(word,pos,save){
  const fresh=pos===null;
  const members=word.knowledge.filter(s=>s.pos===pos);
  const rows=fresh?[sense('','')]:structuredClone(members);
  const dialog=document.createElement('dialog');
  dialog.className='vocab-dialog pos-dialog';
  dialog.innerHTML='<h3></h3><label>词性 <input aria-label="词性" maxlength="18" placeholder="如 adj."></label><section></section><div><button type="button" data-plus>＋ 义项</button><button type="button" data-remove>删除词性</button></div><p role="status"></p><footer><button>取消</button><button>保存修改</button></footer>';
  dialog.querySelector('h3').textContent=word.base+' · '+(fresh?'添加词性':'编辑词性');
  const field=dialog.querySelector('input'),list=dialog.querySelector('section'),hint=dialog.querySelector('p');
  const [plus,remove,cancel,ok]=dialog.querySelectorAll('button');
  field.value=pos||'';
  function append(row){
    const line=document.createElement('div');
    line.innerHTML='<small></small><input aria-label="释义" placeholder="填写释义"><button aria-label="删除义项">×</button>';
    line.querySelector('small').textContent=row.isContextual?'语境':'义项';
    const input=line.querySelector('input');
    input.value=row.definition;
    input.oninput=()=>row.definition=input.value;
    line.querySelector('button').onclick=()=>{
      rows.splice(rows.indexOf(row),1);
      line.remove();
      if(!rows.length)plus.focus();
    };
    list.append(line);
    return input;
  }
  rows.forEach(append);
  plus.onclick=()=>{const row=sense('','');rows.push(row);append(row).focus()};
  function replace(replacement){
    const all=word.knowledge;
    const remaining=all.filter(r=>r.pos!==pos);
    remaining.splice(fresh?remaining.length:all.indexOf(members[0]),0,...replacement);
    save(remaining);dialog.close();
  }
  remove.hidden=fresh;
  remove.onclick=()=>{
    if(confirm('删除 '+(pos||'此词性')+' 及其全部 '+members.length+' 个义项？'))replace([]);
  };
  cancel.onclick=()=>dialog.close();
  ok.onclick=()=>{
    const next=normalizePos(field.value)||field.value.trim().replace(/[.。]+$/,'');
    if(!next){hint.textContent='请填写词性';field.focus();return}
    if(word.knowledge.some(s=>s.pos!==pos && s.pos===next)){hint.textContent='该词性已存在，请点击对应行增减义项。';return}
    if(!rows.length&&!fresh){remove.click();return}
    if(!rows.length||rows.some(r=>!r.definition.trim())){hint.textContent='请填写义项，或移除空白项。';return}
    if(new Set(rows.map(r=>r.definition.trim().normalize('NFC'))).size!==rows.length){hint.textContent='同一词性下有重复义项，请合并后保存。';return}
    for(const row of rows){
      const old=members.find(s=>s.senseId===row.senseId);
      row.pos=next;row.definition=row.definition.trim();
      if(!old||old.pos!==next||old.definition!==row.definition){row.source='manual';row.updatedAt=now()}
    }
    replace(rows);
  };
  dialog.onclose=()=>dialog.remove();
  document.body.append(dialog);dialog.showModal();
  (fresh?field:list.querySelector('input')).focus();
}
