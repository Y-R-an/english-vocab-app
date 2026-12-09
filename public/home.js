import { maybeFirstRunIntro } from './tour.js';

const $ = (id) => document.getElementById(id);
const money = (cents) => '¥' + (cents / 100).toFixed(0);
const fmtDate = (ms) => new Date(ms).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let me = null;
let billing = null;
let authMode = 'login';

async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.body ? 'POST' : 'GET',
    headers: opts.body ? { 'content-type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  let j = null;
  try { j = await res.json(); } catch { j = null; }
  if (!res.ok) {
    const err = new Error((j && j.error) || 'http-' + res.status);
    err.status = res.status;
    err.data = j;
    throw err;
  }
  return j;
}

function toast(text, ms = 2200) {
  const el = $('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, ms);
}

const AUTH_MSG = {
  'bad-email': '邮箱格式不对',
  'weak-password': '密码至少 8 位',
  'email-taken': '这个邮箱已经注册过了',
  'registration-closed': '注册已关闭，请用管理员账号登录',
  'not-allowed': '只允许管理员账号登录',
  'bad-credential': '邮箱或密码不对',
  'too-many': '试得太频繁，等一分钟再来',
  'login-required': '请先登录',
};

function showAuth() {
  authMode = 'login';
  $('auth-wrap').hidden = false;
  $('auth-title').textContent = '管理员登录';
  $('auth-submit').textContent = '登录';
  $('password').autocomplete = 'current-password';
  $('auth-err').hidden = true;
  setTimeout(() => $('email').focus(), 30);
}
const hideAuth = () => { $('auth-wrap').hidden = true; };

function renderNav() {
  const box = $('nav-user');
  if (!me) {
    box.innerHTML = '<button class="btn primary" id="nav-login">管理员登录</button>';
    $('nav-login').onclick = () => showAuth();
    return;
  }
  box.innerHTML = '<span class="pill">积分 <b>' + me.user.credits + '</b></span><a class="pill" href="#top" id="nav-account">' + esc(me.user.email.split('@')[0]) + '</a><button class="btn ghost" id="nav-logout">退出</button>';
  $('nav-logout').onclick = async () => {
    await api('/api/auth/logout', { body: {} }).catch(() => {});
    me = null;
    renderAll();
    toast('已退出');
  };
}

function renderDash() {
  const zone = $('account-zone');
  if (!me) { zone.hidden = true; $('auth-wrap').hidden = true; return; }
  zone.hidden = false;
  $('hello').textContent = '你好，' + me.user.email.split('@')[0];
  $('credits').textContent = me.user.credits;
  $('art-credit').textContent = me.user.credits;
  const yuan = billing ? me.user.credits * billing.creditYuan : me.user.credits * 0.01;
  $('credit-yuan').textContent = yuan.toFixed(2);
  const u = me.usage30d || {};
  $('spent').textContent = (u.credits || 0) + ' 分';
  $('spent-tokens').textContent = ((u.tokens || 0) / 1000).toFixed(1) + 'k tokens · ' + (u.calls || 0) + ' 次调用';
  $('hist-count').textContent = me.history.count;
  $('hist-limit').textContent = '上限 ' + me.history.limit + ' 条';
  $('plan-name').textContent = me.plan.name;
  $('plan-until').textContent = me.user.planUntil ? '到期 ' + new Date(me.user.planUntil).toLocaleDateString('zh-CN') : '永久免费档';
  $('hist-note').textContent = me.history.count + ' / ' + me.history.limit;

  api('/api/history').then(renderHistory).catch(() => {});
}

function renderHistory(j) {
  const ul = $('hist');
  if (!j.items.length) {
    ul.innerHTML = '<li class="empty">还没有清单。做一份，就会自动存到这里。</li>';
    return;
  }
  ul.innerHTML = j.items
    .map((it) => '<li data-id="' + it.id + '"><span class="t">' + esc(it.title) + '</span><span class="d">' + fmtDate(it.updated_at) + '</span><button class="open" data-open="1">打开</button><button data-del="1" title="删除">×</button></li>')
    .join('');
  ul.onclick = async (ev) => {
    const li = ev.target.closest('li[data-id]');
    if (!li) return;
    const id = li.dataset.id;
    if (ev.target.dataset.open) {
      try {
        const r = await api('/api/history/' + id);
        if (!r.item || !r.item.payload) throw new Error('bad');
        sessionStorage.setItem('sheet-v1', JSON.stringify(r.item.payload));
        location.href = '/public/sheet.html';
      } catch { toast('这份记录打不开了'); }
      return;
    }
    if (ev.target.dataset.del) {
      const res = await fetch('/api/history/' + id, { method: 'DELETE' });
      if (res.ok) {
        const [h, m] = await Promise.all([api('/api/history'), api('/api/me')]);
        renderHistory(h);
        me = m;
        renderDash();
        toast('已删除');
      }
    }
  };
}

function renderBilling() {
  if (!billing) return;
  const packs = $('packs');
  packs.innerHTML = billing.packs
    .map((p) => '<button data-pack="' + p.id + '"><b>' + p.credits + ' 积分</b><span>' + money(p.priceCents) + '</span></button>')
    .join('');
  const plans = $('plans');
  plans.innerHTML = billing.plans
    .filter((p) => p.id !== 'free')
    .map((p) => '<button data-plan="' + p.id + '"><b>' + p.name + ' · ' + money(p.priceCents) + '/月</b><span>' + p.credits + ' 积分</span><small>历史记录上限 ' + p.history + ' 条</small></button>')
    .join('');
  const grid = $('price-grid');
  const all = billing.plans;
  grid.innerHTML = all
    .map((p, i) => {
      const hot = p.id === 'plus';
      const feats = p.id === 'free'
        ? ['100 积分', '20 条历史记录', '全部清单与排版功能']
        : [p.credits + ' 积分 / 月', p.history + ' 条历史记录', '优先使用新功能'];
      return '<div class="price' + (hot ? ' hot' : '') + '"><h3>' + p.name + '</h3><div class="num">' + (p.priceCents ? money(p.priceCents) : '0') + '<small>' + (p.priceCents ? ' / 月' : ' / 永久') + '</small></div><ul>' + feats.map((f) => '<li>' + f + '</li>').join('') + '</ul><button class="btn ' + (hot ? 'primary' : '') + '" data-plan="' + p.id + '">' + (p.id === 'free' ? '管理员登录' : '订阅') + '</button></div>';
    })
    .join('');
  grid.onclick = async (ev) => {
    const b = ev.target.closest('[data-plan]');
    if (!b) return;
    const id = b.dataset.plan;
    if (id === 'free') { me ? document.getElementById('cta-new').scrollIntoView({ behavior: 'smooth' }) : showAuth(); return; }
    if (!me) { showAuth(); return; }
    await subscribe(id);
  };
  const bind = (root) => {
    root.onclick = async (ev) => {
      const pack = ev.target.closest('[data-pack]');
      if (pack) return recharge(pack.dataset.pack);
      const plan = ev.target.closest('[data-plan]');
      if (plan) return subscribe(plan.dataset.plan);
    };
  };
  bind(packs);
  bind(plans);
}

async function recharge(packId) {
  try {
    const r = await api('/api/billing/recharge', { body: { packId } });
    toast('已充值 ' + r.credits + ' 积分，余额 ' + r.balance);
  } catch (e) { toast(AUTH_MSG[e.message] || '充值失败'); }
  await refresh();
}

async function subscribe(planId) {
  try {
    const r = await api('/api/billing/subscribe', { body: { planId } });
    toast('已开通 ' + r.plan.name + '，+' + r.credits + ' 积分');
  } catch (e) { toast(AUTH_MSG[e.message] || '订阅失败'); }
  await refresh();
}

function renderAll() {
  renderNav();
  renderDash();
}

async function refresh() {
  try {
    me = await api('/api/me');
  } catch {
    me = null;
  }
  renderAll();
  if (me) api('/api/history').then(renderHistory).catch(() => {});
}

async function loadBilling() {
  try {
    billing = await api('/api/billing/plans');
    renderBilling();
    if (me) renderDash();
    $('art-credit').textContent = me ? me.user.credits : 100;
  } catch {}
}

// 管理员登录
$('auth-x').onclick = hideAuth;
$('auth-wrap').onclick = (e) => { if (e.target.id === 'auth-wrap') hideAuth(); };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideAuth(); });

$('auth-form').onsubmit = async (ev) => {
  ev.preventDefault();
  const btn = $('auth-submit');
  const errBox = $('auth-err');
  btn.disabled = true;
  errBox.hidden = true;
  try {
    const r = await api('/api/auth/login', { body: { email: $('email').value, password: $('password').value } });
    me = { user: r.user, plan: r.plan, history: { count: 0, limit: r.plan.history } };
    hideAuth();
    $('auth-form').reset();
    toast('登录成功');
    await refresh();
    document.getElementById('account-zone').scrollIntoView({ behavior: 'smooth' });
  } catch (e) {
    errBox.textContent = AUTH_MSG[e.message] || '出错了：' + e.message;
    errBox.hidden = false;
  } finally {
    btn.disabled = false;
  }
};

$('cta-start').onclick = () => { me ? location.href = '/public/select.html' : showAuth(); };
document.getElementById('cta-new').onclick = () => { location.href = '/public/select.html'; };

$('cta-demo').addEventListener('click', () => {
  try {
    localStorage.setItem('evs-intro', '1');
    sessionStorage.setItem('evs-tour', '1');
  } catch { /* 忽略 */ }
});

loadBilling().then(refresh).then(() => {
  setTimeout(maybeFirstRunIntro, 700);
});