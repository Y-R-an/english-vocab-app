import { $, readJSON, writeJSON } from './lib/store.js';
export function mountReadingSize(beforeChange = () => {}, signal) {
  const host = $('scale-host');
  host.innerHTML =
    '<button type="button" id="aa" aria-label="调整字号" aria-expanded="false">A<small>A</small></button>';
  host.insertAdjacentHTML(
    'beforeend',
    `    <div class="reading-size" role="group" aria-label="阅读字号">
      <button type="button" id="reading-smaller" aria-label="缩小阅读字号" title="缩小阅读字号">A−</button>
      <button type="button" id="reading-reset" title="恢复默认字号" aria-label="恢复默认字号"><span aria-live="polite">100%</span></button>
      <button type="button" id="reading-larger" aria-label="放大阅读字号" title="放大阅读字号">A+</button>
    </div>
`,
  );
  const aa = $('aa'),
    group = host.lastElementChild;
  let timer;
  function toggle(on) {
    group.hidden = !on;
    aa.setAttribute('aria-expanded', String(on));
    clearTimeout(timer);
    if (on) timer = setTimeout(() => toggle(false), 3600);
  }
  toggle(false);
  aa.onclick = () => toggle(group.hidden);
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!host.contains(e.target)) toggle(false);
    },
    {capture:true,signal},
  );
  host.onkeydown = (e) => {
    if (e.key === 'Escape') toggle(false);
  };
  function restoreSize() {
    const next = readJSON(localStorage, key, 100);
    if (Number.isInteger(next) && next >= 80 && next <= 180 && next % 10 === 0) change(next);
    toggle(false);
  }
  addEventListener('pageshow', e=>{if(e.persisted && host.isConnected)restoreSize()}, {signal});
  addEventListener('folio-view',()=>{if(host.isConnected)restoreSize()}, {signal});

  const key = 'folio:reading-size:v1';
  const smaller = $('reading-smaller'),
    larger = $('reading-larger'),
    reset = $('reading-reset');
  let percent = readJSON(localStorage, key, 100);
  if (!Number.isInteger(percent) || percent < 80 || percent > 180 || percent % 10) percent = 100;
  function renderSize() {
    document.documentElement.style.setProperty('--reading-scale', String(percent / 100));
    reset.firstElementChild.textContent = percent + '%';
    reset.setAttribute('aria-label', '阅读字号 ' + percent + '%，点击恢复默认字号');
    smaller.disabled = percent <= 80;
    larger.disabled = percent >= 180;
  }
  function change(next) {
    if (next === percent) return;
    const restore = beforeChange();
    percent = next;
    renderSize();
    restore?.();
    toggle(true);
    writeJSON(localStorage, key, percent);
  }
  smaller.onclick = () => change(percent - 10);
  larger.onclick = () => change(percent + 10);
  reset.onclick = () => change(100);
  renderSize();
}
