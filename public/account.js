// 顶栏积分挂件 + AI 调用的统一兜底（未登录 / 积分不足 / 实时扣分）
import { activeProvider } from './ai-config.js';
import { backendAvailable } from './runtime.js';
const state = { me: null, local: false };

function chipHost() {
  return document.querySelector('[data-account]') || document.querySelector('.bar .bar-right') || document.querySelector('.bar .right') || document.querySelector('.bar');
}
function render() {
  const host = chipHost();
  if (!host) return;
  let el = document.getElementById('acct-chip');
  if (!el) {
    el = document.createElement('a');
    el.id = 'acct-chip';
    el.className = 'acct';
    el.href = '/public/select.html';
    host.insertBefore(el, host.firstChild);
  }
  const mine = activeProvider();
  if (mine) {
    el.className = 'acct byok';
    el.href = '/public/ai.html';
    el.innerHTML = '<span class="dot"></span>' + mine.label + ' · 自带 Key';
    el.title = '不扣积分；每次调用显示 tokens 和估算金额。点这里换服务商';
    return;
  }
  if (state.local && !state.me) {
    el.className = 'acct byok';
    el.href = '/public/ai.html';
    el.innerHTML = '<span class="dot"></span>本地模式 · 去加 Key';
    el.title = '静态 PWA：不登录、不扣积分。点这里填自己的 API Key';
    return;
  }
  if (state.me) {
    el.className = 'acct';
    el.href = '/public/select.html';
    el.innerHTML = '<span class="dot"></span>积分 <b>' + state.me.user.credits + '</b>';
    el.title = '查看积分与历史记录';
  } else {
    el.className = 'acct guest';
    el.href = '/public/ai.html';
    el.textContent = '未配置 AI · 去设置';
    el.title = '加一个自己的 API Key；或部署后端并登录后使用云端';
  }
}

function toast(text, ms = 2400) {
  let el = document.getElementById('acct-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'acct-toast';
    el.className = 'acct-toast';
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, ms);
}

export function refreshAccount() {
  if (state.local) return Promise.resolve();
  return fetch('/api/me')
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => { state.me = j; render(); })
    .catch(() => {});
}

// 自带 Key 是浏览器直连服务商，不经过 /api/ai 的响应拦截，单独听用量事件。
window.addEventListener('ai-usage', (e) => {
  const u = (e && e.detail && e.detail.usage) || {};
  const n = Number(u.totalTokens || 0);
  const cost = u.costYuan == null ? '' : ' · 约 ¥' + Number(u.costYuan).toFixed(4);
  toast('本次 ' + n.toLocaleString() + ' tokens' + cost, 3200);
});

const origFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : (input && input.url) || '';
  const res = await origFetch(input, init);
  if (url.indexOf('/api/ai') === 0 && res.headers.get('content-type')?.includes('json')) {
    if (res.status === 401) toast('云端 AI 需要登录；也可以去「AI 服务」填自己的 Key');
    else if (res.status === 402) toast('积分用完了；也可以去「AI 服务」换自己的 Key');
    else if (res.ok) {
      res.clone().json().then((j) => {
        if (j && j.mode === 'byok') {
          const u = j.usage || {};
          const n = Number(u.totalTokens || 0);
          const cost = u.costYuan == null ? '' : ' · 约 ¥' + Number(u.costYuan).toFixed(4);
          toast('本次 ' + n.toLocaleString() + ' tokens' + cost, 3200);
          return;
        }
        if (j && typeof j.balance === 'number') {
          state.me = state.me || { user: {} };
          state.me.user.credits = j.balance;
          render();
          if (j.charged > 0) toast('本次消耗 ' + j.charged + ' 积分，余额 ' + j.balance);
        }
      }).catch(() => {});
    }
  }
  return res;
};

backendAvailable().then((ok) => {
  state.local = !ok;
  render();
  if (ok) refreshAccount();
});

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', render);
} else {
  render();
}
