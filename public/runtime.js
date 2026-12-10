// 运行形态：有后端（账号/积分/历史/云端 AI）还是纯静态 PWA（自带 Key）。
// 只探测一次；/api/health 404、超时、返回 HTML 都算静态。
let cached = null;

export async function backendAvailable(timeoutMs = 1200) {
  if (cached !== null) return cached;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch('/api/health', {
      headers: { accept: 'application/json' }, signal: ctl.signal,
    });
    if (!r.ok) return (cached = false);
    const j = await r.json().catch(() => null);
    return (cached = Boolean(j && j.ok && j.backend));
  } catch {
    return (cached = false);
  } finally {
    clearTimeout(timer);
  }
}

export function isLocalMode() {
  return cached === false;
}
