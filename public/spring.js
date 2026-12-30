// Unit-mass damped oscillator. Duration is perceptual, not the settling time.
// Folio presets use 0 <= bounce < 1. Keep velocity across retargeting.
export function advanceSpring(axis, target, dt, duration, bounce) {
  const omega = 2 * Math.PI / duration;
  const decay = omega * (1 - bounce);
  const frequency = Math.sqrt(omega * omega - decay * decay);
  const d = axis.x - target, v = axis.v, e = Math.exp(-decay * dt);
  const c = Math.cos(frequency * dt);
  const s = frequency ? Math.sin(frequency * dt) / frequency : dt;
  axis.x = target + e * (d * c + (v + decay * d) * s);
  axis.v = e * (v * c - (decay * v + omega * omega * d) * s);
}

// Sample once for CSS and Web Animations. The browser handles each frame.
export function springCurve(bounce) {
  const points = [0];
  const axis = {x:0, v:0};
  for (let i = 1; i < 48; i++) {
    advanceSpring(axis, 1, 1.5 / 48, 1, bounce);
    points.push(+axis.x.toFixed(5));
  }
  return 'linear(' + [...points, 1].join(',') + ')';
}
