// 各页共用的小工具：取元素、转义、安全读写 JSON。
// 以前每页各抄一份，转义规则还不一致；现在只有这一份，改一处就是全站。

export const $ = (id) => document.getElementById(id);

export const esc = (s) => String(s == null ? '' : s).replace(
  /[&<>"]/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]),
);

// 隐私模式、配额满、被策略禁用时，存储读写会直接抛异常；
// 页面不该因为「存不下」就白屏，所以统一吞掉失败并给出是否成功的返回值。
export function readJSON(area, key, fallback = null) {
  try {
    const raw = area.getItem(key);
    if (!raw) return fallback;
    const value = JSON.parse(raw);
    return value == null ? fallback : value;
  } catch {
    return fallback;
  }
}

export function writeJSON(area, key, value) {
  try {
    area.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function removeKey(area, key) {
  try { area.removeItem(key); } catch { /* 存不下就算了 */ }
}
