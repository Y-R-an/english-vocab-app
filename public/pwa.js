// PWA：注册 service worker；Chromium 系走安装按钮，iOS / macOS Safari 走手动提示。
const SW = '/sw.js';
const TIP_KEY = 'pwa-tip-v1';
let deferredPrompt = null;

function localhost() {
  return location.hostname === 'localhost' || location.hostname === '127.0.0.1' || location.hostname === '[::1]';
}
function standalone() {
  return window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
}
function ios() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
function macSafari() {
  return /Macintosh/.test(navigator.userAgent)
    && /Safari/.test(navigator.userAgent)
    && !/Chrome|Chromium|Edg|OPR|Firefox/.test(navigator.userAgent);
}
function installButton() {
  return document.getElementById('pwa-install');
}
function hideInstall() {
  const b = installButton();
  if (b) b.hidden = true;
}

if ('serviceWorker' in navigator && (location.protocol === 'https:' || localhost())) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(SW).then(() => {
      navigator.serviceWorker.ready.then((reg) => {
        if (reg.active) reg.active.postMessage({ type: 'warm-data' });
      }).catch(() => {});
    }).catch((err) => console.warn('service worker 注册失败：', err));
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    const worker = navigator.serviceWorker.controller;
    if (worker) worker.postMessage({ type: 'warm-data' });
  });
}

// Chromium（Windows / macOS / Android）的安装提示。
window.addEventListener('beforeinstallprompt', (e) => {
  if (standalone()) return;
  e.preventDefault();
  deferredPrompt = e;
  const b = installButton();
  if (b) b.hidden = false;
});

window.addEventListener('appinstalled', () => {
  deferredPrompt = null;
  hideInstall();
  try { localStorage.setItem('pwa-installed', '1'); } catch { /* 忽略 */ }
});

function bindInstallButton() {
  const b = installButton();
  if (!b) return;
  if (standalone()) { b.hidden = true; return; }
  b.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    try { await deferredPrompt.userChoice; } catch { /* 忽略 */ }
    deferredPrompt = null;
    b.hidden = true;
  });
}

function showTip() {
  if (standalone() || localStorage.getItem(TIP_KEY)) return;
  // 只在选词台提示：考查/清单页右下角有按钮坞，提示条会压住它。
  if (!/\/select\.html$/.test(location.pathname)) return;
  const mobile = ios();
  const mac = macSafari();
  if (!mobile && !mac) return;
  const el = document.createElement('div');
  el.className = 'pwa-tip';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', mobile ? '安装到主屏幕' : '安装到程序坞');
  const text = document.createElement('div');
  const b = document.createElement('b');
  const s = document.createElement('span');
  if (mobile) {
    b.textContent = '装到主屏幕，像 App 一样打开';
    s.textContent = '在 Safari 点「分享」→「添加到主屏幕」。之后从桌面图标进入，有独立窗口。';
  } else {
    b.textContent = '装到程序坞，像 App 一样打开';
    s.textContent = '在 Safari 菜单栏点「文件」→「添加到程序坞」。之后从程序坞打开，有独立窗口。';
  }
  text.append(b, s);
  const close = document.createElement('button');
  close.type = 'button';
  close.setAttribute('aria-label', '关闭');
  close.textContent = '×';
  close.addEventListener('click', () => {
    try { localStorage.setItem(TIP_KEY, '1'); } catch { /* 忽略 */ }
    el.remove();
  });
  el.append(text, close);
  document.body.appendChild(el);
}

function bootPwa() {
  bindInstallButton();
  setTimeout(showTip, 1200);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootPwa);
} else {
  bootPwa();
}