import { syncDraftHistory } from './flow.js';
import { $, readJSON, writeJSON } from './lib/store.js';
import { notify } from './notice.js';
import { getHistory, saveHistory } from './local-history.js';

export function todayTitle(date = new Date()) {
  return date.getFullYear() + '年' + (date.getMonth() + 1) + '月' + date.getDate() + '日 默写清单';
}

const key = 'folio:signature:v1';
let signature = {};

export function footer(foot, name, page, count) {
  const label = document.createElement('span');
  label.textContent = name;
  const number = document.createElement('span');
  number.textContent = count > 1 ? '第 ' + page + ' / ' + count + ' 页' : '';
  const sign = document.createElement('span');
  sign.className = 'signature';
  if (signature.image?.startsWith('data:image/png;base64,')) {
    const img = new Image();
    img.alt = '签名';
    img.src = signature.image;
    sign.append(img);
  } else sign.textContent = signature.text || '';
  foot.replaceChildren(label, number, sign);
}

// 仅保存缩小后的透明 PNG，不把签名写入历史记录或发给服务器。
async function signaturePNG(file) {
  if (!['image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024)
    throw new Error('请选择 10 MB 以内的 PNG 或 WebP 图片');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 800 / bitmap.width, 180 / bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/png');
}

export function mountSettings(sheet, refresh, signal) {
  try { signature = readJSON(localStorage, key, {}); } catch { signature = {}; }
  const input = $('sheet-name');
  const fallback = sheet.defaultTitle ||= todayTitle();
  input.value = sheet.printTitle || fallback;
  input.placeholder = fallback;
  const note=$('sheet-note');
  note.value=sheet.note||'';
  addEventListener('pageshow',e=>{
    if(!e.persisted || !sheet.historyId)return;
    const saved=getHistory(sheet.historyId);
    if(!saved)return;
    input.value=sheet.printTitle=saved.title;
    note.value=sheet.note=saved.payload.note||'';
    refresh();
  },{signal});
  addEventListener('folio-title',({detail})=>{
    if(detail.id!==sheet.historyId)return;
    input.value=sheet.printTitle=detail.title;
    refresh();
  },{signal});
  input.oninput = note.oninput = () => {
    sheet.note=note.value;
    sheet.printTitle = input.value.trim() || fallback;
    const exam = readJSON(sessionStorage, 'exam-v1');
    if (exam && exam.createdAt === sheet.createdAt && exam.historyId === sheet.historyId) {
      exam.printTitle = sheet.printTitle; exam.note=sheet.note;
      writeJSON(sessionStorage, 'exam-v1', exam);
    }
    if (!writeJSON(sessionStorage, 'sheet-v1', sheet)) notify('标题仅在本页生效，浏览器无法保存');
    refresh();
    persist();
  };
  input.onchange=()=>{input.value=sheet.printTitle};
  function persist() {
    syncDraftHistory(sheet);
    const id = sheet.historyId;
    if (!id || !getHistory(id)) return;
    try { saveHistory({ id, title: sheet.printTitle, payload: {...getHistory(id).payload,printTitle:sheet.printTitle,note:sheet.note} }); }
    catch { notify('历史记录中的标题未更新'); }
  };
  input.onkeydown = note.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) e.target.blur(); };
  $('title').onclick = e => {
    e.stopPropagation();
    if ($('paper-pop').hidden) $('paper-btn').click();
    input.focus();
    input.select();
  };
  const text = $('sign-text');
  const file = $('sign-file');
  text.value = signature.text || '';
  function update(value) {
    signature = value;
    try { localStorage.setItem(key, JSON.stringify(value)); }
    catch { notify('签名仅在本页生效，浏览器无法保存'); }
    refresh();
  }
  text.oninput = () => update({ text: text.value });
  $('clear-sign').onclick = () => { text.value = ''; update({}); };
  file.onchange = async () => {
    const selected = file.files[0];
    if (!selected) return;
    file.value = '';
    try {
      const image = await signaturePNG(selected);
      text.value = '';
      update({ image });
      notify('已使用图片签名');
    } catch (e) { notify(e.name === 'Error' ? e.message : '图片无法读取，请重新选择'); }
  };
}

// 只在主动洗牌时生成索引，排版、翻页和打印都沿用这份顺序。
export function shuffledOrder(length, previous = [], random = Math.random) {
  const order = Array.from({ length }, (_, i) => i);
  for (let i = length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  if (length > 1 && order.every((n, i) => n === (previous[i] ?? i))) {
    [order[0], order[1]] = [order[1], order[0]];
  }
  return order;
}
