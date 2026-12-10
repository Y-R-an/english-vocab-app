// 流程模型：选词台 → 考查 → 清单。
//
// 两件事收在这里：
// 1. 「上一级」不是写死的层级，而是真实走过的路（trail）。每页加载时登记一次，
//    返回时沿原路退回并把路剪短，所以退两级就是退到上两级，不会在两页之间弹。
// 2. 选词台的草稿：选到哪、开了哪档、选了哪张考试词表，都按会话存一份，
//    从考查/清单退回来时原样还原。
import { readJSON, writeJSON, removeKey } from './lib/store.js';

export const STEPS = [
  { id: 'select', label: '选词', path: '/public/select.html' },
  { id: 'exam', label: '考查', path: '/public/exam.html' },
  { id: 'sheet', label: '清单', path: '/public/sheet.html' },
];
export const STEP = Object.fromEntries(STEPS.map((s) => [s.id, s]));

const TRAIL_KEY = 'folio:trail:v1';
const SELECT_DRAFT_KEY = 'folio:select-draft:v1';
const TRAIL_MAX = 12;

// 页面 → 步骤：按文件名判断，末尾带查询串也不影响
export function stepOf(pathname = location.pathname) {
  if (pathname.endsWith('/exam.html')) return 'exam';
  if (pathname.endsWith('/sheet.html')) return 'sheet';
  return 'select';
}

function readTrail() {
  const t = readJSON(sessionStorage, TRAIL_KEY, []);
  return Array.isArray(t) ? t.filter((e) => e && e.id) : [];
}
const saveTrail = (t) => writeJSON(sessionStorage, TRAIL_KEY, t.slice(-TRAIL_MAX));

// 每页进来登记一次。同一页连续登记不算新的一步（刷新不该多出一级）。
// 记地址时只留规范地址：?text= / ?showcase= 这类一次性参数不跟着退回，
// 否则「回到选词」会当成开新内容，草稿反而不还原。
export function visit(id = stepOf()) {
  const t = readTrail();
  const url = STEP[id] ? STEP[id].path : location.pathname;
  const last = t[t.length - 1];
  if (last && last.id === id) return t;
  t.push({ id, url });
  saveTrail(t);
  return t;
}

// 上一级 = 路里最近一个「不是当前这步」的步骤
export function backTarget(id = stepOf()) {
  const t = readTrail();
  for (let i = t.length - 1; i >= 0; i--) {
    if (t[i].id !== id) return { id: t[i].id, url: t[i].url, index: i };
  }
  return null;
}

// 退回去：把路剪到目标那一步，之后从那一页再退就是它自己的上一级
export function goBack(fallbackHref) {
  const t = backTarget();
  if (!t) {
    if (fallbackHref) location.href = fallbackHref;
    return;
  }
  saveTrail(readTrail().slice(0, t.index + 1));
  location.href = t.url;
}

// 固定跳转的返回链接（不是「上一级」，比如清单页永远能回选词台）：
// 按地址走，但把 trail 剪到目标那一步，免得来回点把路越堆越长。
export function mountFixed(el, href, label) {
  if (!el) return;
  if (href) el.href = href;
  if (label) el.textContent = '← ' + label;
  el.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
    e.preventDefault();
    const url = el.getAttribute('href');
    const id = stepOf(new URL(url, location.origin).pathname);
    const t = readTrail();
    for (let i = t.length - 1; i >= 0; i--) {
      if (t[i].id === id) { saveTrail(t.slice(0, i + 1)); break; }
    }
    location.href = url;
  });
}

// 页面上的「← 回到 X」：有来路按来路写，没有来路（直接打开链接）退回默认上一级
export function mountBack(el, fallback = { href: '/public/select.html', label: '选词台' }) {
  if (!el) return;
  const t = backTarget();
  if (t) {
    el.href = t.url;
    el.textContent = '← 回到' + (STEP[t.id] ? STEP[t.id].label : '上一级');
  } else {
    el.href = fallback.href;
    el.textContent = '← 回到' + fallback.label;
  }
  el.addEventListener('click', (e) => {
    // 新标签页 / 中键交给浏览器，别拦
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
    e.preventDefault();
    goBack(el.getAttribute('href'));
  });
}

// 步骤条：走过的可以回，没到过的要等数据齐了才点得动
function reachable() {
  const hasSheet = Boolean(readJSON(sessionStorage, 'sheet-v1'));
  const hasExam = Boolean(readJSON(sessionStorage, 'exam-v1'));
  return { select: true, exam: hasExam || hasSheet, sheet: hasSheet };
}

export function renderSteps(mount, id = stepOf()) {
  if (!mount) return;
  const can = reachable();
  mount.innerHTML = STEPS.map((s, i) => {
    const sep = i ? '<i aria-hidden="true">›</i>' : '';
    if (s.id === id) return sep + '<span class="step-cur" aria-current="page">' + s.label + '</span>';
    return sep + (can[s.id]
      ? '<a href="' + s.path + '">' + s.label + '</a>'
      : '<span class="step-off" aria-disabled="true">' + s.label + '</span>');
  }).join('');
}

// ---- 选词台草稿 ----
export function saveSelectDraft(draft) {
  return writeJSON(sessionStorage, SELECT_DRAFT_KEY, { v: 1, savedAt: Date.now(), ...draft });
}

export function loadSelectDraft() {
  const d = readJSON(sessionStorage, SELECT_DRAFT_KEY, null);
  return d && d.v === 1 && typeof d.text === 'string' && d.text ? d : null;
}

export function clearSelectDraft() {
  removeKey(sessionStorage, SELECT_DRAFT_KEY);
}
