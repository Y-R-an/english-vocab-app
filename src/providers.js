// AI 服务商：云端与自带 Key（BYOK）共用一套描述。
// 这里只处理「怎么连、怎么算钱」，不碰任何账号或积分逻辑。
export const CLOUD_PROVIDER = {
  id: 'cloud',
  label: '云端 API',
  kind: 'cloud',
  baseUrl: '',
  model: '',
  apiKey: '',
  priceIn: 0,
  priceOut: 0,
};

export const PROVIDER_PRESETS = [
  { id: 'deepseek', label: 'DeepSeek', kind: 'openai-compatible', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', priceIn: 2, priceOut: 8, keyUrl: 'https://platform.deepseek.com/api_keys', note: '官方接口；单价按 ¥/百万 token。' },
  { id: 'openai', label: 'OpenAI', kind: 'openai-compatible', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', priceIn: 0, priceOut: 0, keyUrl: 'https://platform.openai.com/api-keys', note: '需要能访问 api.openai.com；单价可留空，只显示 tokens。' },
  { id: 'moonshot', label: 'Moonshot / Kimi', kind: 'openai-compatible', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k', priceIn: 0, priceOut: 0, keyUrl: 'https://platform.moonshot.cn/console/api-keys', note: '' },
  { id: 'zhipu', label: '智谱 GLM', kind: 'openai-compatible', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash', priceIn: 0, priceOut: 0, keyUrl: 'https://bigmodel.cn/usercenter/apikeys', note: '' },
  { id: 'qwen', label: '通义千问 / DashScope', kind: 'openai-compatible', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus', priceIn: 0, priceOut: 0, keyUrl: 'https://bailian.console.aliyun.com/', note: '' },
  { id: 'openrouter', label: 'OpenRouter', kind: 'openai-compatible', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini', priceIn: 0, priceOut: 0, keyUrl: 'https://openrouter.ai/keys', note: '聚合多家模型；模型名写 provider/model。' },
  { id: 'siliconflow', label: '硅基流动', kind: 'openai-compatible', baseUrl: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen2.5-7B-Instruct', priceIn: 0, priceOut: 0, keyUrl: 'https://cloud.siliconflow.cn/account/ak', note: '' },
  { id: 'ollama', label: 'Ollama（本机）', kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b', priceIn: 0, priceOut: 0, keyUrl: '', note: '本机跑模型，不需要 Key；电脑上要先启动 ollama serve。' },
  { id: 'custom', label: '自定义 / 兼容接口', kind: 'openai-compatible', baseUrl: '', model: '', priceIn: 0, priceOut: 0, keyUrl: '', note: '任何 OpenAI 兼容的 /chat/completions 地址。' },
];

const cleanId = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
const cleanText = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);

export function normalizeBaseUrl(raw) {
  let s = String(raw || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

// 返回 null 表示这条配置不能用；服务端/前端都只认这个结果。
export function normalizeProvider(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = raw.kind === 'cloud' ? 'cloud' : 'openai-compatible';
  const baseUrl = normalizeBaseUrl(raw.baseUrl);
  const model = cleanText(raw.model, 120);
  const apiKey = String(raw.apiKey || '').trim().slice(0, 400);
  if (kind === 'cloud') return { ...CLOUD_PROVIDER };
  if (!baseUrl || !model) return null;
  const priceIn = Number(raw.priceIn);
  const priceOut = Number(raw.priceOut);
  return {
    id: cleanId(raw.id) || 'custom',
    label: cleanText(raw.label, 40) || '自定义',
    kind,
    baseUrl,
    model,
    apiKey,
    priceIn: Number.isFinite(priceIn) && priceIn >= 0 ? priceIn : 0,
    priceOut: Number.isFinite(priceOut) && priceOut >= 0 ? priceOut : 0,
  };
}

export function providerHost(provider) {
  try { return new URL(provider && provider.baseUrl || '').hostname.toLowerCase(); } catch { return ''; }
}

// 本机/内网地址：BYOK 可以连 Ollama，但不能让公网用户拿服务端当内网扫描器。
export function isPrivateHost(host) {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return false;
  if (h === 'localhost' || h === '::1' || h.endsWith('.localhost')) return true;
  if (/^(127\.|10\.|192\.168\.|169\.254\.)/.test(h)) return true;
  const m = h.match(/^172\.(\d{1,3})\./);
  if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return true;
  if (/^f[cd][0-9a-f]{2}:/.test(h) || /^fe80:/.test(h)) return true;
  return false;
}

// 只用于缓存键：同一个地址/模型共用一个缓存，不含 Key。
export function providerFingerprint(provider) {
  const p = provider || CLOUD_PROVIDER;
  const s = [p.id, p.kind, p.baseUrl, p.model].join('|');
  // 浏览器和 Node 共用的短指纹，不用于安全，只用来区分缓存。
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36).padStart(7, '0');
}

// Estimates only. https://api-docs.deepseek.com/zh-cn/quick_start/pricing/
const holidays={
  2026:[[101,103],[215,223],[404,406],[501,505],[619,621],[925,927],[1001,1007]],
  2027:[[101,103],[205,213],[403,405],[501,505],[609,609],[915,915],[1001,1007]],
};
function peakTime(at){
  const d=new Date(at+8*3600000), h=d.getUTCHours(), date=(d.getUTCMonth()+1)*100+d.getUTCDate();
  if(!d.getUTCDay()||d.getUTCDay()===6||h<9||h>=18||(h>=12&&h<14))return false;
  const calendar=holidays[d.getUTCFullYear()];
  return calendar?!calendar.some(([a,b])=>date>=a&&date<=b):null;
}
export function providerCost(usage={},provider={},at=Date.now()){
  const count=v=>Number.isSafeInteger(v)&&v>=0?v:null;
  const i=count(usage.prompt_tokens),o=count(usage.completion_tokens);
  let hit=count(usage.prompt_cache_hit_tokens??usage.prompt_tokens_details?.cached_tokens);
  let miss=count(usage.prompt_cache_miss_tokens);
  if(i!=null){
    if(hit==null&&miss!=null&&miss<=i)hit=i-miss;
    if(miss==null&&hit!=null&&hit<=i)miss=i-hit;
  }
  const model=usage.model||provider.model||'';
  const totalTokens=count(usage.total_tokens)??((i||0)+(o||0));
  const complete=i!=null&&o!=null&&totalTokens===i+o&&totalTokens>0;
  let costYuan=null,priceVersion='自定义';
  if(providerHost(provider)==='api.deepseek.com'){
    const peak=peakTime(at);
    const rates=/^deepseek-(?:flash|v4-flash(?:-vision-exp)?|v4[.]1-flash-1214)$/i.test(model)?[.02,1,4]:
      /^deepseek-v4-pro(?:-0813)?$/i.test(model)?[.15,4.5,13.5]:null;
    priceVersion='DS-2026-12 · '+(peak===null?'时段待核算':peak?'高峰':'空闲');
    if(complete&&rates&&peak!==null&&hit!=null&&miss!=null&&hit+miss===i)
      costYuan=(peak?2:1)*(hit*rates[0]+miss*rates[1]+o*rates[2])/1e6;
  }else if(complete&&(provider.priceIn>0||provider.priceOut>0)){
    costYuan=(i*(provider.priceIn||0)+o*(provider.priceOut||0))/1e6;
  }
  return {model,requestId:usage.requestId,promptTokens:i,completionTokens:o,totalTokens,
    cacheHit:hit,cacheMiss:miss,costYuan,priced:costYuan!=null,priceVersion};
}
