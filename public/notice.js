import {springCurve} from './spring.js';
// 在原生模态框打开时，把提示放在顶层的对话框内，仍可点击关闭。
let bar, timer;
export function dismissNotice() {
  clearTimeout(timer);
  bar?.classList.remove('visible');
}

export function notify(message, ms = 3600) {
  if (!message) return dismissNotice();
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'folio-notice';
    bar.style.setProperty('--notice-spring',CSS.supports('animation-timing-function','linear(0,1)')
      ? springCurve(.28) : 'cubic-bezier(.18,.9,.26,1.12)');
    bar.innerHTML = '<span role="status" aria-live="polite"></span><button type="button" aria-label="关闭提示">×</button>';
    bar.lastChild.onclick = dismissNotice;
    bar.onpointerenter = () => clearTimeout(timer);
    bar.onpointerleave = () => { timer = setTimeout(dismissNotice, 1800); };
  }
  const host = document.querySelector('dialog[open]') || document.body;
  if (bar.parentNode !== host) host.append(bar);
  bar.firstChild.textContent = message;
  bar.classList.add('visible');
  clearTimeout(timer);
  timer = setTimeout(dismissNotice, ms);
}
