// 仅供环境光使用。空间以视口中心为原点，时间只在可见且动画运行时推进。
export const kinds = ['n', 'v', 'adj', 'adv', 'pron', 'other', 'x'];
const turn = 2 * Math.PI;

// 在相邻随机节点之间平滑插值，节点处速度为零。每条波的四组节点互相独立。
function noise(time, seed) {
  const i = Math.floor(time);
  const f = time - i;
  const value = index => {
    let v = Math.imul(index ^ seed, 0x45d9f3b);
    v = Math.imul(v ^ (v >>> 16), 0x45d9f3b);
    return (v >>> 0) / 2147483648 - 1;
  };
  const a = value(i);
  return a + (value(i + 1) - a) * f * f * (3 - 2 * f);
}

export function createField(saved, seed = Math.floor(Math.random() * 2147483647)) {
  const field = {
    seed: Number.isInteger(saved?.seed) ? saved.seed : seed,
    time: Number.isFinite(saved?.time) ? saved.time : 0,
    strength: Number.isFinite(saved?.strength) && saved.strength >= 0 && saved.strength <= 1 ? saved.strength : 0,
    desired: 0,
    waves: kinds.map((kind, i) => {
      const w = { kind, direction: i % 2 ? -1 : 1, phase: i * 2.4,
        weight: 0, drive: 0, target: 0, height: 0, lift: 0, extent: 0 };
      const previous = saved?.waves?.[i];
      if (previous && Number.isFinite(previous.phase)) {
        w.phase = previous.phase;
        for (const k of ['weight', 'drive', 'height', 'lift']) {
          if (Number.isFinite(previous[k]) && previous[k] >= 0 && previous[k] <= 1) w[k] = previous[k];
        }
      }
      return w;
    }),
  };
  return field;
}

export function snapshot({seed, time, strength, waves}) {
  return {seed, time, strength, waves: waves.map(({phase,weight,drive,height,lift}) =>
    ({phase,weight,drive,height,lift}))};
}

export function setTargets(field, { counts = {}, n = 0, fall = false, rise = false }) {
  field.fallMs = fall ? 1600 : 0;
  if (rise) field.riseMs = 1600;
  else if (!n || field.desired !== Math.min(n,48)/48) field.riseMs = 0;
  field.desired = Math.min(n, 48) / 48;
  for (const w of field.waves) {
    const share = Math.sqrt((counts[w.kind] || 0) / (n || 1));
    w.extent = share;
    const power = share * (0.43 + 0.42 * field.desired);
    w.target = power;
  }
}

// 二级阻尼的解析步进。保留驱动量与输出间的差，快速换词时速度连续。
function damp(w, key, drive, goal, dt, tau) {
  if (w[key] === goal && w[drive] === goal) return false;
  const step = dt / tau, decay = Math.exp(-step);
  const delta = w[drive] - goal;
  w[key] = goal + (w[key] - goal + delta * step) * decay;
  w[drive] = goal + delta * decay;
  if (Math.max(Math.abs(w[key] - goal), Math.abs(w[drive] - goal)) >= 0.0005) return true;
  w[drive] = w[key] = goal;
  return false;
}

export function advance(field, ms, viewportWidth, viewportHeight, reduced) {
  const dt = reduced ? 0 : Math.min(80, ms);
  const rising = field.riseMs > 0, falling = field.fallMs > 0;
  if (falling) field.fallMs = reduced ? 0 : Math.max(0,field.fallMs-dt);
  if (rising) field.riseMs = reduced ? 0 : Math.max(0,field.riseMs-dt);
  field.time += dt / 1000;
  field.strength += (field.desired - field.strength) * (reduced ? 1 : 1 - Math.exp(-dt / 520));
  let moving = false;
  for (const [i, w] of field.waves.entries()) {
    if (reduced) {
      w.weight = w.drive = w.target;
      w.height = w.lift = w.extent;
    } else {
      if (damp(w, 'weight', 'drive', w.target, dt, w.target > w.drive ? (rising ? 310 : 155) : (falling ? 520 : 225))) moving = true;
      if (damp(w, 'height', 'lift', w.extent, dt, rising || falling ? 410 : 245)) moving = true;
    }
    const seed = field.seed + i * 197;
    const t = field.time + 37.17 * i;
    const rate = 1 + 0.27 * noise(t / (5.7 + i * 0.41), seed);
    w.phase += w.direction * turn * rate * dt / (20000 - 12000 * field.strength);
    const wavelength = 1560 + 260 * noise(t / (12.3 + i * 0.61), seed + 1);
    w.cycles = viewportWidth / wavelength;
    w.center = 1 - (0.105 + 0.415 * w.height);
    w.amplitude = (0.022 + 0.126 * w.height) * Math.min(1, 960 / viewportHeight)
      * (1 + 0.11 * noise(t / (7.1 + i * 0.34), seed + 2));
    // 层级只改变局部混色权重，不改变总光强或绘制顺序。
    w.layer = Math.exp(1.6 * noise(t / (4.4 + i * 0.53), seed + 3));
  }
  return !reduced && (moving || field.desired > 0);
}
