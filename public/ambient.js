import { createField, snapshot, setTargets, advance } from './light-field.js';
import {colorGroup} from '../src/word-pos.js';
const pref = 'folio:light-enabled';
const root = document.createElement('div');
root.className = 'edge-light';
root.setAttribute('aria-hidden', 'true');
// 固定分辨率的波形渐变填充。每个词性最多一条，像素工作量与窗口和单词数无关。
const canvas = document.createElement('canvas');
const width = canvas.width = 144;
const height = canvas.height = 40;
root.append(canvas);
const ctx = canvas.getContext('2d');
const pixels = ctx?.createImageData(width, height);
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const motionKey = 'folio:wave-motion:v2';
let saved;
try { saved = JSON.parse(sessionStorage.getItem(motionKey)); } catch {}
const field = createField(saved);
const { waves } = field;
let viewportWidth = innerWidth, viewportHeight = innerHeight, resizePending = false;
// 仅初始化时解析词性原色。用 OKLCH 的色相单位向量跨越 0°，明度和色度单独混合。
function lightColor(hex) {
  const linear = shift => {
    const v = ((hex >> shift) & 255) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const r = linear(16), g = linear(8), b = linear(0);
  const l = Math.cbrt(0.41222147*r + 0.53633254*g + 0.05144599*b);
  const m = Math.cbrt(0.21190350*r + 0.68069955*g + 0.10739696*b);
  const s = Math.cbrt(0.08830246*r + 0.28171884*g + 0.62997870*b);
  const lightness = 0.21045426*l + 0.79361779*m - 0.00407205*s;
  const a = 1.97799850*l - 2.42859221*m + 0.45059371*s;
  const z = 0.02590404*l + 0.78277177*m - 0.80867577*s;
  const chroma = Math.hypot(a, z);
  const unit = 1 / Math.max(chroma, 1e-8);
  return {
    L: 0.881 + (lightness - 0.84) * 0.32,
    C: Math.min(0.125, chroma * 1.38),
    hx: a * unit, hy: z * unit,
    influence: Math.min(1, 0.04 + chroma * 11),
  };
}

// 线性 RGB 转 sRGB 的幂运算只做一次。越界通道限制在显示色域内。
const gamma = Uint8ClampedArray.from({ length: 4097 }, (_, i) => {
  const v = i / 4096;
  return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
});
function cube(v) { return v * v * v; }
function channel(v) {
  return gamma[Math.max(0, Math.min(4096, Math.round(v * 4096)))];
}
const column = new Float32Array(height * 6);

let lastFocus, lastMix, lastCount, timer, frame, previous = 0;
window.addEventListener('pagehide', () => {
  try { sessionStorage.setItem(motionKey, JSON.stringify(snapshot(field))); } catch {}
});

// Only the current samples are retained. Projection and smoothing share
// the existing field tick; no sensor event touches layout or starts a loop.
let tiltX=0,tiltY=0,targetX=0,targetY=0,neutral,sampleTime=0;
let pagePulse=0,menuPulse=0,menuX=0;
function resetTilt(){neutral=null;targetX=targetY=0}
function sample(event){
  if(!Number.isFinite(event.beta)||!Number.isFinite(event.gamma))return;
  const angle=screen.orientation?.angle ?? window.orientation ?? 0;
  if(!neutral || neutral.angle!==angle)neutral={angle,b:event.beta,g:event.gamma};
  const x=event.gamma-neutral.g, y=(event.beta-neutral.b+540)%360-180;
  const r=angle*Math.PI/180;
  const limit=v=>Math.min(1,Math.max(-1,v/24));
  targetX=limit(x*Math.cos(r)+y*Math.sin(r));
  targetY=limit(y*Math.cos(r)-x*Math.sin(r));
  sampleTime=performance.now();
}
function mountTilt(toggle){
  const box=document.getElementById('light-tilt');
  if(!box || !window.DeviceOrientationEvent || !isSecureContext)return;
  box.parentElement.hidden=false;
  let granted=false;
  function sync(){
    window.removeEventListener('deviceorientation',sample);
    resetTilt();
    box.disabled=motion.matches || root.hidden;
    if(granted && box.checked && !box.disabled && !document.hidden)
      window.addEventListener('deviceorientation',sample,{passive:true});
  }
  box.onchange=async()=>{
    if(box.checked && !granted){
      try{
        const api=window.DeviceOrientationEvent;
        granted=!api.requestPermission || await api.requestPermission()==='granted';
      }catch{granted=false}
      if(!granted)box.checked=false;
    }
    sync();
  };
  toggle?.addEventListener('change',sync);
  document.addEventListener('visibilitychange',sync);
  motion.addEventListener('change',sync);
  window.addEventListener('orientationchange',resetTilt);
  sync();
}
function draw(now,dt) {
  if(now-sampleTime>1500)resetTilt();
  const blend=1-Math.exp(-dt/230);
  tiltX+=blend*(targetX-tiltX);tiltY+=blend*(targetY-tiltY);
  const pulse=t=>motion.matches || !t?0:Math.sin(Math.min(1,(now-t)/650)*Math.PI)**2;
  const global=pulse(pagePulse),local=pulse(menuPulse);
  const dx=motion.matches?0:tiltX*.022+global*.012;
  const dy=motion.matches?0:tiltY*.018;

  const data = pixels.data;
  const active = waves.filter(w => w.weight > 0);
  for (let x = 0; x < width; x++) {
    column.fill(0);
    const u=(x+.5)/width;
    const spread=local?local*.018*Math.exp(-24*(u-menuX)**2):0;
    for (const w of active) {
      const crest = -Math.sin(2 * Math.PI * w.cycles * (u-.5+dx*(1+w.amplitude)) + w.phase);
      const edge = Math.max(0,Math.min(.999,w.center-w.amplitude*(crest+global*.085)+dy*(.7+u*.6)-spread));
      // 在各自的峰顶提高局部权重，让占比较小的波也能从下方透出来。
      const prominence = 1 + 0.72 * crest;
      const colorWeight = prominence * prominence * w.influence * w.layer;
      // 波形为填充上沿。越靠近底部越浓，高波在底部的混色中也占更大比重。
      const top = edge * (height - 1);
      const scale = 1 / (height - 1 - top);
      const gain = w.weight * (0.62 + 0.84 * (1 - edge));
      for (let y = Math.ceil(top); y < height; y++) {
        const depth = (y - top) * scale;
        const feather = Math.min(1, depth * 5);
        const power = gain * depth * (2 - depth) * feather;
        // 透明度由总光强决定。颜色采用局部三次方权重。
        const j = y * 6;
        const vote = power * power * power * colorWeight;
        column[j] += power;
        column[j + 1] += vote;
        column[j + 2] += w.L * vote;
        column[j + 3] += w.C * vote;
        column[j + 4] += w.hx * vote;
        column[j + 5] += w.hy * vote;
      }
    }
    for (let y = 0; y < height; y++) {
      const j = y * 6, p = (y * width + x) * 4, sum = column[j];
      const votes = column[j + 1];
      if (!votes) {
        data[p + 3] = 0;
        continue;
      }
      const L = column[j + 2] / votes, C = column[j + 3] / votes;
      const hx = column[j + 4], hy = column[j + 5];
      // 接近互补且势均力敌时平滑过渡，避免方向翻转产生色相闪跳。
      const scale = C / Math.sqrt(0.94 * (hx * hx + hy * hy) + 0.06 * votes * votes);
      const a = hx * scale, b = hy * scale;
      const l = cube(L + 0.39633778*a + 0.21580376*b);
      const m = cube(L - 0.10556135*a - 0.06385417*b);
      const s = cube(L - 0.08948418*a - 1.29148555*b);
      data[p] = channel(4.07674166*l - 3.30771159*m + 0.23096993*s);
      data[p + 1] = channel(-1.26843800*l + 2.60975740*m - 0.34131940*s);
      data[p + 2] = channel(-0.00419609*l - 0.70341861*m + 1.70761470*s);
      data[p + 3] = 211 * (1 - Math.exp(-2 * sum));
    }
  }
  ctx.putImageData(pixels, 0, 0);
}

function tick(now) {
  frame = 0;
  const interval = resizePending ? 1000 / 15 : 1000 / 30;
  if (previous && now - previous < interval - 1) return schedule();
  const dt = previous ? Math.min(now - previous, 80) : 0;
  previous = now;
  if (resizePending) {
    viewportWidth = innerWidth;
    viewportHeight = innerHeight;
    resizePending = false;
  }
  const moving = advance(field, dt, viewportWidth, viewportHeight, motion.matches);
  draw(now,dt);
  if (moving) schedule();
}
function schedule() {
  if (ctx && !printing && !frame && !timer && !root.hidden && !document.hidden && root.isConnected) {
    frame = requestAnimationFrame(tick);
  }
}
function restart() {
  cancelAnimationFrame(frame);
  frame = previous = 0;
  schedule();
}
let printing = false;
addEventListener('beforeprint', () => { printing = true; restart(); });
addEventListener('afterprint', () => { printing = false; restart(); });
document.addEventListener('visibilitychange', restart);
motion.addEventListener('change', restart);
function suspend() {
  if ((!frame && !timer) || motion.matches) return;
  cancelAnimationFrame(frame);
  frame = previous = 0;
  clearTimeout(timer);
  timer = setTimeout(() => { timer = null; schedule(); }, 180);
}
// 调整窗口时优先处理正文换行，在已有帧循环内合并重采样请求。
addEventListener('resize', () => {
  resizePending = true;
  schedule();
}, { passive: true });
document.addEventListener('scroll', suspend, { passive: true, capture: true });

// The selection owns the wave targets. Focus only changes the backing colour.
let revealTimer;
function endReveal(){
  clearTimeout(revealTimer);
  revealTimer = null;
  document.documentElement.removeAttribute('data-light-rise');
}
function show(counts,n,focus,filtered){
  const style=document.documentElement.style;
  const mix=JSON.stringify([n,...waves.map(w=>counts[w.kind]||0)]);
  const rise = filtered && lastCount === 0 && n > 0 && !motion.matches && !root.hidden;
  const fall = lastCount > 0 && n === 0 && !motion.matches && !root.hidden;
  if (revealTimer && (lastCount !== n || focus)) endReveal();
  if (rise || fall) {
    document.documentElement.setAttribute('data-light-rise',fall?'out':'in');
    revealTimer = setTimeout(endReveal, 1650);
    // 空词篮时已停止绘制，不将空闲时间计入第一帧。
    previous = 0;
  }
  if(mix!==lastMix){
    const amount=1-Math.exp(-n/6);
    style.setProperty('--light-mix',(amount*100).toFixed(3)+'%');
    style.setProperty('--field-alpha',String(Math.sqrt(amount)));
    setTargets(field,{counts,n,rise,fall});
    lastMix=mix;
    schedule();
  }
  if(lastFocus!==focus || lastCount!==n){
    // Clearing focus without changing the selection reveals a neutral backing.
    const clear=lastFocus && !focus && n && n===lastCount;
    lastFocus=focus;
    lastCount=n;
    style.setProperty('--focus-tone',focus
      ? 'color-mix(in srgb, var(--c-'+focus+') 32%, var(--base-tone))'
      : clear?'white':'var(--base-tone)');
  }
}
export function updateLight(words,lightKey='',filtered=false){
  const counts={};
  let n=0, focus='';
  for(const w of words.values()){
    if(!w.base?.trim())continue;
    n++;
    const tag=colorGroup(w.resolvedPos || w.contextSense?.pos || w.pos || w.abbr);
    if(w.base===lightKey)focus=tag;
    // Every selected lemma contributes one unit, even with several saved uses.
    const tags=new Set([tag]);
    for(const [gi,s] of Object.entries(w.occurrenceSenses||{})){
      if(+gi!==(w.gi??w.gis?.[0]))tags.add(colorGroup(s.pos || s.abbr));
    }
    for(const kind of tags)counts[kind]=(counts[kind]||0)+1/tags.size;
  }
  show(counts,n,focus,filtered);
}
try { root.hidden=localStorage.getItem(pref)==='off'; } catch {}
export function mountLight() {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const palette = getComputedStyle(document.documentElement);
    for (const w of waves) {
      const color = parseInt(palette.getPropertyValue('--c-' + w.kind).trim().slice(1), 16);
      Object.assign(w, lightColor(color));
    }
    document.body.prepend(root);
    schedule();
  }));
  const toggle = document.getElementById('light-enable');
  document.addEventListener('folio-menu',e=>{
    if(motion.matches || root.hidden || !lastCount)return;
    const rect=e.detail.getBoundingClientRect();
    menuX=(rect.x+rect.width/2)/innerWidth;
    menuPulse=performance.now();
  });
  window.addEventListener('folio-view',()=>{pagePulse=performance.now()});
  if (toggle) {
    toggle.checked = !root.hidden;
    toggle.onchange = () => {
      root.hidden = !toggle.checked;
      resizePending = true;
      restart();
      try {
        localStorage.setItem(pref, root.hidden ? 'off' : 'on');
      } catch {}
    };
  }
  mountTilt(toggle);
}
