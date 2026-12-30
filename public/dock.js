
/* dock.js — 右下悬浮控件坞
 * 每个 .dock-item 收起时是 42 的圆形按钮，展开时按 data-w/data-h 向左上长出；
 * 展开/收起的进度 p 直接驱动 morphTrack 的形态（圆环 ↔ 横条），
 * 所以「条蜷成圆环」和尺寸变化是同一根时间轴，不会出现两层动画对不齐。
 */
const NS = 'http://www.w3.org/2000/svg';

function svgEl(name, attrs) {
  const n = document.createElementNS(NS, name);
  if (attrs) for (const k in attrs) n.setAttribute(k, attrs[k]);
  return n;
}

function cumLen(xy) {
  const cum = [0];
  for (let i = 1; i < xy.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]));
  }
  return cum;
}

function toD(xy) {
  if (!xy.length) return '';
  let d = 'M' + xy[0][0].toFixed(2) + ',' + xy[0][1].toFixed(2);
  for (let i = 1; i < xy.length; i++) {
    if (Math.abs(xy[i][0] - xy[i - 1][0]) < 0.01 && Math.abs(xy[i][1] - xy[i - 1][1]) < 0.01) continue;
    d += 'L' + xy[i][0].toFixed(2) + ',' + xy[i][1].toFixed(2);
  }
  return d;
}

/* 折线上长度 len 处的点与法线方向 */
function atLen(xy, cum, len) {
  const total = cum[cum.length - 1];
  len = Math.max(0, Math.min(total, len));
  let i = 1;
  while (i < cum.length - 1 && cum[i] < len) i++;
  const p = xy[i - 1], q = xy[i];
  const seg = cum[i] - cum[i - 1] || 1;
  const t = (len - cum[i - 1]) / seg;
  const x = p[0] + (q[0] - p[0]) * t;
  const y = p[1] + (q[1] - p[1]) * t;
  const dx = q[0] - p[0], dy = q[1] - p[1];
  const L = Math.hypot(dx, dy) || 1;
  return { x, y, nx: -dy / L, ny: dx / L };
}

/* 按 u∈[0,1] 从折线里取 [a,b]。折线是按 u 均匀采样的，所以直接切。 */
function subPath(xy, a, b) {
  const n = xy.length - 1;
  const f0 = Math.max(0, Math.min(1, a)) * n;
  const f1 = Math.max(0, Math.min(1, b)) * n;
  if (f1 - f0 < 0.01) return [];
  const at = (f) => {
    const i = Math.min(n - 1, Math.floor(f));
    const t = f - i;
    return [xy[i][0] + (xy[i + 1][0] - xy[i][0]) * t, xy[i][1] + (xy[i + 1][1] - xy[i][1]) * t];
  };
  const out = [at(f0)];
  for (let i = Math.floor(f0) + 1; i < f1; i++) out.push(xy[i]);
  out.push(at(f1));
  return out;
}

/* 条 ↔ 环。p=0 圆环，p=1 横条。
 *
 * 形态不是「两端点线性插值」，而是把这一条带子当真弯起来：
 * 带子长度 L 从环周长 C=2πR 连续长到条的跨度 L0，弯曲角 φ 从 2π 连续松到 0，
 * 曲率半径 ρ=L/φ 于是从 R 一路放大到无穷（=直线）。u 是带子上的位置，
 * 整条带子是一段圆弧：相对弧中点的转角 θ=(u-0.5)φ，点 = 弧中心 + ρ(sinθ, 1-cosθ)。
 * 环态时两端在正上方合口，u 增大是逆时针绕行（上→左→下→右）。
 */
export function morphTrack(svg, opts = {}) {
  const o = Object.assign({
    dots: 5, radius: 17, inset: 34, stroke: 6, selStroke: 3,
    select: true, tick: 4, barY: null,
  }, opts);
  const id = 'g' + Math.random().toString(36).slice(2, 8);

  const defs = svgEl('defs');
  let grad = null;
  if (o.select) {
    grad = svgEl('linearGradient', { id, gradientUnits: 'userSpaceOnUse', x1: '0', y1: '0', x2: '56', y2: '0' });
    const s1 = svgEl('stop', { offset: '0' });
    s1.style.stopColor = 'var(--rail-hard, #d9772b)';
    const s2 = svgEl('stop', { offset: '1' });
    s2.style.stopColor = 'var(--rail-easy, #f7e6bd)';
    grad.append(s1, s2);
    defs.append(grad);
  }
  svg.append(defs);

  const track = svgEl('path', { fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  track.style.stroke = 'var(--rail-track, rgba(28,26,23,.14))';
  track.style.strokeWidth = o.stroke + 'px';
  const sel = o.select ? svgEl('path', { fill: 'none', 'stroke-linecap': 'round' }) : null;
  if (sel) {
    sel.style.stroke = 'url(#' + id + ')';
    sel.style.strokeWidth = o.selStroke + 'px';
  }
  const ticks = o.tick ? svgEl('path', { fill: 'none', 'stroke-linecap': 'round' }) : null;
  if (ticks) {
    ticks.style.stroke = 'var(--rail-tick, rgba(28,26,23,.42))';
    ticks.style.strokeWidth = '1.1px';
  }
  if (sel) svg.append(track, sel);
  else svg.append(track);
  if (ticks) svg.append(ticks);

  let W = 56, H = 56, P = 0, LO = -1, HI = -1;
  let geo = null;

  function build(w, h, p) {
    const R = o.radius;
    const barY = o.barY == null ? h / 2 : o.barY;
    const L0 = Math.max(10, w - o.inset * 2);          // 条的长度
    const C = 2 * Math.PI * R;                         // 环的周长
    const L = C + (L0 - C) * p;                        // 带子一边弯一边长，长到条的跨度
    const phi = 2 * Math.PI * (1 - p);                 // 总弯曲角
    // 环心对齐 56 方块的脸中心（右贴边、宽 56 → 圆心 x = w - 28）。
    // 别按半径算：R 一换（level 17 / AI 15）环就跟着横移，看上去偏在一边。
    const ringC = [w - 28, h / 2];                      // 环心
    const barC = [w - o.inset - L0 / 2, barY];         // 条的中点
    // p=0 是环、p=1 是条，所以从环心往条的中点插
    const mid = [ringC[0] + (barC[0] - ringC[0]) * p, ringC[1] + (barC[1] - ringC[1]) * p];
    let xy = [];
    if (phi < 0.002) {
      xy = [[mid[0] - L0 / 2, mid[1]], [mid[0] + L0 / 2, mid[1]]];
    } else {
      const rho = L / phi;
      const m = Math.max(48, Math.ceil((phi / (2 * Math.PI)) * 160));
      for (let i = 0; i <= m; i++) {
        const a = (i / m - 0.5) * phi;
        xy.push([mid[0] + rho * Math.sin(a), mid[1] - rho * (1 - Math.cos(a))]);
      }
    }
    // 按包围盒把整块居中到 mid：环态时环心正好落在 mid 上，条态时条的中点落在 mid 上
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const q of xy) {
      if (q[0] < x0) x0 = q[0];
      if (q[0] > x1) x1 = q[0];
      if (q[1] < y0) y0 = q[1];
      if (q[1] > y1) y1 = q[1];
    }
    const dx = mid[0] - (x0 + x1) / 2;
    const dy = mid[1] - (y0 + y1) / 2;
    for (const q of xy) { q[0] += dx; q[1] += dy; }
    const cum = cumLen(xy);
    return { xy, cum, L, phi, R, n: o.dots };
  }

  function draw(w, h, p) {
    W = w; H = h; P = p;
    svg.setAttribute('width', w.toFixed(2));
    svg.setAttribute('height', h.toFixed(2));
    if (grad) grad.setAttribute('x2', w.toFixed(2));
    geo = build(w, h, p);
    const { xy, cum, n } = geo;

    // 环态两端重合，闭合画完不留接缝；一弯开就按开口路径画，两端各自圆头
    track.setAttribute('d', p <= 0.03 ? toD(xy) + 'Z' : toD(xy));

    if (sel) {
      if (LO < 0 || HI < 0) sel.setAttribute('d', '');
      else sel.setAttribute('d', toD(subPath(xy, LO / n, (HI + 1) / n)));
    }
    if (ticks) {
      const total = cum[cum.length - 1];
      let d = '';
      for (let i = 1; i < n; i++) {
        const g = atLen(xy, cum, (i / n) * total);
        const k = o.tick;
        d += 'M' + (g.x - g.nx * k).toFixed(2) + ',' + (g.y - g.ny * k).toFixed(2) +
             'L' + (g.x + g.nx * k).toFixed(2) + ',' + (g.y + g.ny * k).toFixed(2);
      }
      ticks.setAttribute('d', d);
      // 收起成环时不画刻度：环上没有「5 格」这回事，露出来只会变成一圈刺
      ticks.style.opacity = String(Math.max(0, (p - 0.35) / 0.65));
    }
  }

  draw(56, 56, 0);

  return {
    draw,
    setRange(lo, hi) {
      LO = lo; HI = hi;
      draw(W, H, P);
    },
    get range() { return [LO, HI]; },
    width() { return W; },
    progress() { return P; },
  };
}

/* 控件坞本体：负责开合、悬停、点击外部、动效尺寸，并把进度喂给 rail。 */
export function mountDock(root, hooks = {}) {
  const size = parseFloat(getComputedStyle(root).getPropertyValue('--dock-size')) || 42;
  const HOVER = window.matchMedia('(hover: hover) and (pointer: fine)');
  const items = new Map();
  let openId = '';

  root.querySelectorAll('[data-dock]').forEach((el) => {
    const id = el.dataset.dock;
    const shell = el.querySelector('.dock-shell');
    const face = el.querySelector('.dock-face');
    if (!shell) return;
    const item = {
      id, el, shell, face,
      W: Number(el.dataset.w) || size,
      H: Number(el.dataset.h) || size,
      H0: Number(el.dataset.h) || size,
      p: 0, anim: 0, open: false, pinned: false, held: false, rail: null, closeTimer: 0,
    };
    shell.style.width = size + 'px';
    shell.style.height = size + 'px';
    el.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => closeItem(item, true)));
    items.set(id, item);
  });

  function apply(item) {
    const w = size + (item.W - size) * item.p;
    const h = size + (item.H - size) * item.p;
    item.shell.style.width = w.toFixed(2) + 'px';
    item.shell.style.height = h.toFixed(2) + 'px';
    if (item.rail) item.rail.draw(w, h, item.p);
  }

  function animate(item, to, then) {
    cancelAnimationFrame(item.anim);
    // 独立弹层不改变按钮外框，避免向相邻工具扩张。
    if (item.W === size && item.H === size) {
      item.p = to;
      if (then) then();
      return;
    }
    const from = item.p;
    if (Math.abs(to - from) < 0.001) {
      item.p = to;
      apply(item);
      if (then) then();
      return;
    }
    const t0 = performance.now();
    const dur = to > from ? 460 : 320;
    const step = (now) => {
      const t = Math.min(1, (now - t0) / dur);
      const e = to > from ? 1 - Math.pow(1 - t, 3) : t * t * (3 - 2 * t);
      item.p = from + (to - from) * e;
      apply(item);
      if (t < 1) item.anim = requestAnimationFrame(step);
      else if (then) then();
    };
    item.anim = requestAnimationFrame(step);
  }

  function openItem(item, pin) {
    if (openId && openId !== item.id) closeItem(items.get(openId), false);
    openId = item.id;
    item.pinned = Boolean(pin) || item.pinned;
    if (!item.open) {
      item.open = true;
      item.el.classList.add('open');
      if (item.face) item.face.setAttribute('aria-expanded', 'true');
      item.H = Math.min(item.H0, Math.max(120, window.innerHeight - 150));
      animate(item, 1);
      if (hooks.onOpen) hooks.onOpen(item.id);
    }
  }

  function closeItem(item, force) {
    if (!item) return;
    if (item.pinned && !force) return;
    item.pinned = false;
    if (!item.open) return;
    item.open = false;
    item.el.classList.remove('open');
    if (item.face) item.face.setAttribute('aria-expanded', 'false');
    if (openId === item.id) openId = '';
    animate(item, 0);
    if (hooks.onClose) hooks.onClose(item.id);
  }

  items.forEach((item) => {
    item.el.addEventListener('pointerenter', () => {
      if (!HOVER.matches) return;
      clearTimeout(item.closeTimer);
      if (!item.open) openItem(item, false);
    });
    item.el.addEventListener('pointerleave', () => {
      if (!HOVER.matches) return;
      if (item.pinned || item.held) return;
      clearTimeout(item.closeTimer);
      item.closeTimer = setTimeout(() => closeItem(item, false), 200);
    });
    if (item.face) {
      item.face.addEventListener('click', (e) => {
        e.stopPropagation();
        if (item.open) closeItem(item, true);
        else openItem(item, true);
      });
    }
  });

  document.addEventListener('pointerdown', (e) => {
    const item = items.get(openId);
    if (!item) return;
    if (!item.el.contains(e.target)) closeItem(item, true);
  }, true);

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const item = items.get(openId);
    if (item) closeItem(item, true);
  });

  return {
    items,
    isOpen: (id) => openId === id,
    open: (id, pin) => { const it = items.get(id); if (it) openItem(it, pin); },
    close: (id, force = true) => { const it = items.get(id); if (it) closeItem(it, force); },
    closeAll: () => { const it = items.get(openId); if (it) closeItem(it, true); },
    attachRail(id, rail) {
      const it = items.get(id);
      if (!it) return;
      it.rail = rail;
      const w = parseFloat(it.shell.style.width) || size;
      const h = parseFloat(it.shell.style.height) || size;
      rail.draw(w, h, it.p);
    },
    hold(id, on) { const it = items.get(id); if (it) it.held = Boolean(on); },
    item: (id) => items.get(id),
    refresh(id) {
      const it = items.get(id);
      if (it && it.open) {
        it.H = Math.min(it.H0, Math.max(120, window.innerHeight - 150));
        animate(it, 1);
      }
    },
  };
}