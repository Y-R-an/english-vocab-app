// 主题：只存一个键，页面加载时尽早套到 html 上。
const KEY = 'evs-theme-v1';

export function getTheme() {
  try { return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'; } catch { return 'light'; }
}

export function applyTheme(theme) {
  const t = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = t;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t === 'dark' ? '#14110e' : '#fbf8f3');
}

export function initTheme() {
  applyTheme(getTheme());
}

export function setTheme(theme) {
  const t = theme === 'dark' ? 'dark' : 'light';
  try { localStorage.setItem(KEY, t); } catch { /* 忽略 */ }
  applyTheme(t);
  return t;
}
