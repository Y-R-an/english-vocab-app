import {popover} from './toolbar.js';
import {ledger,money,accountOf} from './ledger.js';
import { activeProvider,onAiUsage, setUsageScope } from './ai-config.js';


const memory = new Map();

export function newUsageId() {
  return crypto.randomUUID?.() || Date.now()+'-'+Math.random().toString(36).slice(2);
}

function read(id) {
  try {
    const saved = JSON.parse(sessionStorage.getItem('folio:tokens:'+id));
    if (saved) return saved;
  } catch { /* 存储不可用时保留当前页面的用量 */ }
  return memory.get(id) || {tokens:0,input:0,output:0,unknown:0,calls:0,cost:0,priced:true,tasks:{}};
}

let sharedUse, onChange;
export function mountTokenMeter(callback, options = {}) {
  if(callback)onChange=callback;
  if(sharedUse)return sharedUse;
  let current;
  const meter = document.createElement('div');
  meter.className = 'token-meter';
  // 选词台把 AI 状态与用量合并进同一块面板；考查/清单只显示用量面板。
  const ai = options.aiStatus || document.body.matches('.flow-exam,.flow-sheet')
    ? '<div class="token-ai"><i class="token-ai-dot" id="ai-dot"></i><b id="ai-tok">检查 AI 中…</b><span id="ai-cost"></span><a class="ai-set" href="/public/ai.html" title="选云端服务或填自己的 Key">设置</a></div>'
    : '';
  meter.innerHTML = '<button class="token-face" type="button" aria-expanded="false" aria-controls="token-breakdown" title="查看费用"><strong aria-live="polite"></strong><span class="token-currency">CNY</span></button><div class="token-breakdown" id="token-breakdown" hidden>' + ai + '<b>费用估算</b><div class="token-rows"></div><button type="button" id="reset-cost">重置临时计费</button><div class="balance-modes"><button type="button" aria-pressed="true">DeepSeek</button><button type="button" aria-pressed="false">Folio</button><button type="button">刷新</button></div><p class="balance" role="status"></p><small></small></div>';
  // 并入当前页右下角的竖排按钮坞，排在控件坞最下方。
  const host = document.querySelector('.dock, .act-dock');
  if (host) host.append(meter);
  else {
    meter.dataset.host = 'floating';
    document.body.append(meter);
  }
  const total = meter.querySelector('strong');
  const panel = meter.querySelector('.token-rows');
  const face = meter.querySelector('.token-face');
  const breakdown = meter.querySelector('.token-breakdown');
  const note = meter.querySelector('small');
  const balance=meter.querySelector('.balance');
  let open=false,internal=false,revision=0,cache=null;
  async function refresh(){
    try{
      const s=await ledger();
      const amount=money(s.total-s.baseline);
      total.textContent=amount.slice(1);
      total.style.setProperty('--amount-size',Math.min(12,62/total.textContent.length)+'px');
      face.setAttribute('aria-label','查看费用，临时计费 '+total.textContent+' 元');
      total.toggleAttribute('data-long',total.textContent.length>7);
      panel.innerHTML='<div>临时计费<b>'+amount+'</b></div><div>累计计费<b>'+money(s.total)+'</b></div>';
      note.textContent=s.unknown?'有 '+s.unknown+' 次待核算，仅累计已知估算':'用量估算不代表实际扣款，实际费用以服务商账单为准';
    }catch{note.textContent='本地计费不可用';total.textContent='—';face.setAttribute('aria-label','本地计费不可用')}
  }
  const [official,folio,reload]=meter.querySelectorAll('.balance-modes button');
  official.onclick=()=>{internal=false;syncBalance()};
  folio.onclick=()=>{internal=true;syncBalance()};
  reload.onclick=()=>syncBalance(true);
  async function syncBalance(force=false){
    const seq=++revision,p=activeProvider(),account=accountOf(p);
    official.setAttribute('aria-pressed',String(!internal));
    folio.setAttribute('aria-pressed',String(internal));
    const last=!internal && p && cache?.account===account && cache.credential===p.apiKey && cache.base===p.baseUrl ? cache:null;
    if(!force && last && Date.now()-last.time<60000){
      balance.textContent='缓存 · '+last.text;return;
    }
    balance.textContent='正在查询…';
    const signal=AbortSignal.timeout(7500);
    const get=async(url,headers={})=>{
      const r=await fetch(url,{signal,headers,cache:'no-store',redirect:'error'});
      if(!r.ok)throw Error(String(r.status));
      return r.json();
    };
    try{
      if(internal){
        const data=await get('/api/folio/balance');
        if(seq!==revision)return;
        balance.textContent=['Folio 剩余 '+data.credits+' 额度','近 30 天已用 '+data.spent+' 额度',
          '仅限应用内服务，不支持提现或转账','最近变动',
          ...data.history.map(r=>new Date(r.created_at).toLocaleString()+' '+r.reason+' '+(r.delta>0?'+':'')+r.delta)].join('\n');
        return;
      }
      const enabled=p?/^https:\/\/api\.deepseek\.com(?:\/v1)?\/?$/.test(p.baseUrl)&&p.apiKey:(await get('/api/ai/status')).balanceSupported;
      if(seq!==revision)return;
      if(!enabled){balance.textContent='当前配置不支持查询 DeepSeek 余额';return}
      const data=p?await get('https://api.deepseek.com/user/balance',{Authorization:'Bearer '+p.apiKey}):await get('/api/ai/balance');
      if(seq!==revision)return;
      if(typeof data.is_available!=='boolean'||!Array.isArray(data.balance_infos)||!data.balance_infos.length)throw Error();
      const time=Date.now();
      const lines=data.balance_infos.map(row=>{
        if(!['CNY','USD'].includes(row.currency)||![row.total_balance,row.topped_up_balance,row.granted_balance].every(n=>/^-?\d+(?:\.\d+)?$/.test(String(n))))throw Error();
        return row.currency+' 总额 '+row.total_balance+'\n充值 '+row.topped_up_balance+' · 赠送 '+row.granted_balance;
      });
      const text=['DeepSeek · '+(data.is_available?'可用':'不可用'),...lines,new Date(time).toLocaleString()].join('\n');
      if(p)cache={account,base:p.baseUrl,credential:p.apiKey,time,text};
      balance.textContent=text;
      for(const row of data.balance_infos)ledger({kind:'balance',time,account:row.currency==='CNY'?account:account+':USD',currency:row.currency,total:Number(row.total_balance),gift:row.granted_balance}).catch(()=>{});
    }catch(err){
      if(seq===revision)balance.textContent=(internal&&err.message==='401'?'请先登录 Folio':'余额查询失败，请重试')+(last?'\n缓存 · '+last.text:'');
    }
  }
  function setOpen(next){
    open=Boolean(next);
    meter.classList.toggle('open',open);
    face.setAttribute('aria-expanded',String(open));
    breakdown.hidden=!open;
    popover(face,breakdown,open,()=>setOpen(false));
    if(open){refresh();syncBalance()}
  }
  meter.querySelector('#reset-cost').onclick=async()=>{
    try{await ledger({kind:'reset',time:Date.now()})}catch{note.textContent='重置失败'}
  };
  function render(data){onChange?.(data)}
  total.textContent='…';
  requestAnimationFrame(refresh);
  addEventListener('folio-cost',refresh);
  addEventListener('folio-cost-error',()=>{note.textContent='费用流水保存失败'});
  addEventListener('folio-settings-return',()=>{revision++;cache=null;balance.textContent='';setOpen(false)});
  function use(id = newUsageId()) {
    current = id;
    setUsageScope(id);
    render(read(id));
    return id;
  }
  onAiUsage(({scope,usage={},task})=>{
    if (!scope) return;
    const data = read(scope);
    const input = Number(usage.promptTokens || usage.prompt_tokens || 0);
    const output = Number(usage.completionTokens || usage.completion_tokens || 0);
    const tokens = Number(usage.totalTokens || usage.total_tokens || input+output);
    data.calls++;
    if (tokens>0) {
      data.input += input;
      data.output += output;
      data.tokens += tokens;
      data.tasks[task] = (data.tasks[task] || 0)+tokens;
    } else data.unknown++;
    if (usage.costYuan == null || !tokens) data.priced = false;
    else data.cost += Number(usage.costYuan);
    memory.set(scope,data);
    try { sessionStorage.setItem('folio:tokens:'+scope,JSON.stringify(data)); } catch { /* 内存回退 */ }
    if (scope === current) render(data);
  });
  face.addEventListener('click',()=>setOpen(!open));
  document.addEventListener('pointerdown', e => { if (!meter.contains(e.target)) setOpen(false); }, true);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && open) setOpen(false);
  });
  addEventListener('pageshow', e=>{ if(e.persisted){refresh(); if(current)render(read(current))} });
  addEventListener('folio-view',()=>setOpen(false));
  sharedUse=use;
  return use;
}
