// 首次使用引导：灰色遮罩 + 高亮目标 + 点击前进。
// 没有第三方依赖；每一步只认一个 CSS 选择器，目标没出现就退化成居中卡片。
const $ = (s, r = document) => r.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function isTourActive() {
  try { return sessionStorage.getItem('evs-tour') === '1'; } catch { return false; }
}

function mountRoot(html, cls) {
  const root = document.createElement('div');
  root.className = cls;
  root.innerHTML = html;
  document.body.appendChild(root);
  return root;
}

function endCardHtml(opts) {
  const e = opts.end || {};
  return '<div class="tour-end-card" role="dialog" aria-modal="true">' +
    '<p class="tour-eyebrow">演示结束</p>' +
    '<h3>' + (e.title || '整条流程走完了') + '</h3>' +
    '<p>' + (e.text || '选词、定考查、出纸，就是日常用法。现在可以拿自己的文章做一份。') + '</p>' +
    '<div class="tour-end-actions">' +
      '<a class="tour-primary" href="' + (e.href || '/public/select.html') + '">' + (e.startText || '开始自己做') + '</a>' +
      '<button class="tour-ghost" id="tour-again">' + (e.againText || '再看一遍') + '</button>' +
    '</div>' +
  '</div>';
}

export function startTour(steps, opts = {}) {
  if (!Array.isArray(steps) || !steps.length) return;
  if (document.getElementById('tour-root')) return;
  const root = mountRoot(
    '<div class="tour-shade" data-side="top"></div>' +
    '<div class="tour-shade" data-side="bottom"></div>' +
    '<div class="tour-shade" data-side="left"></div>' +
    '<div class="tour-shade" data-side="right"></div>' +
    '<div class="tour-ring" aria-hidden="true"></div>' +
    '<div class="tour-card" role="dialog" aria-modal="true" aria-live="polite">' +
      '<div class="tour-top"><span class="tour-count"></span><button class="tour-exit" type="button">退出演示</button></div>' +
      '<h3 class="tour-title"></h3>' +
      '<p class="tour-text"></p>' +
      '<div class="tour-foot"><span class="tour-hint"></span><button class="tour-next" type="button">下一步</button></div>' +
    '</div>',
    'tour-root'
  );
  const ui = {
    top: $('[data-side="top"]', root), bottom: $('[data-side="bottom"]', root),
    left: $('[data-side="left"]', root), right: $('[data-side="right"]', root),
    ring: $('.tour-ring', root), card: $('.tour-card', root), count: $('.tour-count', root),
    title: $('.tour-title', root), text: $('.tour-text', root), hint: $('.tour-hint', root),
    next: $('.tour-next', root), exit: $('.tour-exit', root),
  };
  let idx = -1;
  let current = null;
  let onTargetClick = null;
  let stopped = false;

  const shades = [ui.top, ui.bottom, ui.left, ui.right];
  for (const s of shades) {
    s.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
    s.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  }

  function stop(removeFlag) {
    if (stopped) return;
    stopped = true;
    if (current) current.classList.remove('tour-target');
    if (current && onTargetClick) current.removeEventListener('click', onTargetClick, true);
    root.remove();
    if (removeFlag !== false) {
      try { sessionStorage.removeItem('evs-tour'); } catch { /* 忽略 */ }
    }
  }

  function setMask(el) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (!el) {
      ui.top.style.cssText = 'left:0;top:0;width:100%;height:100%';
      ui.bottom.style.cssText = 'left:0;top:0;width:0;height:0';
      ui.left.style.cssText = 'left:0;top:0;width:0;height:0';
      ui.right.style.cssText = 'left:0;top:0;width:0;height:0';
      ui.ring.style.display = 'none';
      return;
    }
    const pad = 7;
    const r = el.getBoundingClientRect();
    const top = Math.max(0, r.top - pad);
    const left = Math.max(0, r.left - pad);
    const right = Math.min(vw, r.right + pad);
    const bottom = Math.min(vh, r.bottom + pad);
    ui.top.style.cssText = 'left:0;top:0;width:100%;height:' + top + 'px';
    ui.bottom.style.cssText = 'left:0;top:' + bottom + 'px;width:100%;height:' + Math.max(0, vh - bottom) + 'px';
    ui.left.style.cssText = 'left:0;top:' + top + 'px;width:' + left + 'px;height:' + Math.max(0, bottom - top) + 'px';
    ui.right.style.cssText = 'left:' + right + 'px;top:' + top + 'px;width:' + Math.max(0, vw - right) + 'px;height:' + Math.max(0, bottom - top) + 'px';
    ui.ring.style.display = 'block';
    ui.ring.style.left = left + 'px';
    ui.ring.style.top = top + 'px';
    ui.ring.style.width = Math.max(0, right - left) + 'px';
    ui.ring.style.height = Math.max(0, bottom - top) + 'px';
  }

  function placeCard(rect) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cw = ui.card.offsetWidth;
    const ch = ui.card.offsetHeight;
    if (!rect) {
      ui.card.style.left = Math.max(16, (vw - cw) / 2) + 'px';
      ui.card.style.top = Math.max(16, (vh - ch) / 2) + 'px';
      return;
    }
    let x = clamp(rect.left + rect.width / 2 - cw / 2, 16, Math.max(16, vw - cw - 16));
    let y;
    if (rect.bottom + 16 + ch <= vh - 16) y = rect.bottom + 16;
    else if (rect.top - 16 - ch >= 16) y = rect.top - 16 - ch;
    else {
      y = Math.max(16, vh - ch - 16);
      x = clamp(vw - cw - 16, 16, Math.max(16, vw - cw - 16));
    }
    ui.card.style.left = x + 'px';
    ui.card.style.top = y + 'px';
  }

  async function waitFor(selector, timeout) {
    const until = Date.now() + (timeout || 6000);
    while (Date.now() < until) {
      const el = document.querySelector(selector);
      if (el) return el;
      await sleep(80);
    }
    return null;
  }

  async function show(n) {
    if (stopped) return;
    if (n >= steps.length) { finish(); return; }
    idx = n;
    const st = steps[n];
    ui.count.textContent = (n + 1) + ' / ' + steps.length;
    ui.title.textContent = st.title || '';
    ui.text.textContent = st.text || '';
    ui.hint.textContent = st.advance === 'click' ? (st.hint || '点高亮处继续') : '';
    ui.next.hidden = st.advance === 'click';
    ui.next.textContent = st.nextText || (n === steps.length - 1 ? '完成' : '下一步');
    ui.card.classList.remove('show');
    if (typeof st.before === 'function') {
      try { await st.before(); } catch (err) { console.warn('tour before:', err); }
    }
    let el = null;
    if (st.target) {
      el = await waitFor(st.target, st.wait);
      if (el) {
        try { el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' }); } catch { /* 忽略 */ }
        await sleep(260);
      }
    }
    current = el;
    setMask(el);
    requestAnimationFrame(() => {
      placeCard(el ? el.getBoundingClientRect() : null);
      ui.card.classList.add('show');
    });
    if (el && st.advance === 'click') {
      el.classList.add('tour-target');
      onTargetClick = () => {
        if (!onTargetClick) return;
        el.removeEventListener('click', onTargetClick, true);
        onTargetClick = null;
        if (st.terminal) { stop(false); return; }
        setTimeout(() => show(n + 1), st.delay || 260);
      };
      el.addEventListener('click', onTargetClick, true);
    }
  }

  function finish() {
    stop(false);
    try { sessionStorage.removeItem('evs-tour'); } catch { /* 忽略 */ }
    const end = mountRoot('<div class="tour-shade full"></div>' + endCardHtml(opts), 'tour-intro');
    end.addEventListener('click', (e) => {
      if (e.target.closest('#tour-again')) {
        location.href = (opts.end && opts.end.restart) || '/public/select.html?demo=1';
      }
    });
  }

  ui.next.addEventListener('click', () => {
    if (idx >= steps.length - 1) finish(); else show(idx + 1);
  });
  ui.exit.addEventListener('click', () => stop(true));
  const onResize = () => {
    if (!current) return;
    setMask(current);
    placeCard(current.getBoundingClientRect());
  };
  window.addEventListener('resize', onResize);
  const onKey = (e) => {
    if (e.key === 'Escape') { stop(true); window.removeEventListener('keydown', onKey); }
    else if (e.key === 'Enter' && !ui.next.hidden) { ui.next.click(); }
  };
  window.addEventListener('keydown', onKey);
  show(0);
}

// 首页第一次来：只弹一次，给「看演示 / 先自己用」两个出口。
export function maybeFirstRunIntro() {
  let seen = false;
  try { seen = localStorage.getItem('evs-intro') === '1'; } catch { seen = false; }
  if (seen || isTourActive()) return;
  if (new URLSearchParams(location.search).has('no-intro')) return;
  if (document.getElementById('tour-intro')) return;
  const root = mountRoot(
    '<div class="tour-shade full"></div>' +
    '<div class="tour-end-card tour-welcome" role="dialog" aria-modal="true">' +
      '<p class="tour-eyebrow">第一次用</p>' +
      '<h3>跟着点一遍，90 秒看完</h3>' +
      '<p>从一段文章开始：圈词、选短语和长句、勾考查、出双栏清单。演示内容都是预生成的，不调用 AI，也不扣积分。</p>' +
      '<div class="tour-end-actions">' +
        '<button class="tour-primary" id="tour-start" type="button">开始演示</button>' +
        '<button class="tour-ghost" id="tour-skip" type="button">先自己用</button>' +
      '</div>' +
    '</div>',
    'tour-intro'
  );
  const close = (demo) => {
    try { localStorage.setItem('evs-intro', '1'); } catch { /* 忽略 */ }
    root.remove();
    if (demo) {
      try { sessionStorage.setItem('evs-tour', '1'); } catch { /* 忽略 */ }
      location.href = '/public/select.html?demo=1';
    }
  };
  $('#tour-start', root).addEventListener('click', () => close(true));
  $('#tour-skip', root).addEventListener('click', () => close(false));
}