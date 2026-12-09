// 顶栏积分挂件 + AI 调用的统一兜底（未登录 / 积分不足 / 实时扣分）
const state = { me: null };

function chipHost() {
  return document.querySelector('.bar .bar-right') || document.querySelector('.bar .right') || document.querySelector('.bar');
}
function render() {
  const host = chipHost();
  if (!host) return;
  let el = document.getElementById('acct-chip');
  if (!el) {
    el = document.createElement('a');
    el.id = 'acct-chip';
    el.className = 'acct';
    el.href = '/';
    host.insertBefore(el, host.firstChild);
  }
  if (sessionStorage.getItem('evs-tour') === '1') {
    el.className = 'acct demo';
    el.href = '#';
    el.textContent = '演示模式';
    el.title = '预生成内容，不调用 AI，也不扣积分';
    return;
  }
  if (state.me) {
    el.className = 'acct';
    el.href = '/#account-zone';
    el.innerHTML = '<span class="dot"></span>积分 <b>' + state.me.user.credits + '</b>';
    el.title = '查看积分与历史记录';
  } else {
    el.className = 'acct guest';
    el.href = '/';
    el.textContent = '登录后可用 AI';
    el.title = '请用管理员账号登录';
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
  return fetch('/api/me')
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => { state.me = j; render(); })
    .catch(() => {});
}

const origFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : (input && input.url) || '';
  const res = await origFetch(input, init);
  if (url.indexOf('/api/ai') === 0 && res.headers.get('content-type')?.includes('json')) {
    if (res.status === 401) toast('登录后才能用 AI 标注；请用管理员账号登录');
    else if (res.status === 402) toast('积分用完了，去主页充值或订阅');
    else if (res.ok) {
      res.clone().json().then((j) => {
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

refreshAccount();

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', render);
} else {
  render();
}
