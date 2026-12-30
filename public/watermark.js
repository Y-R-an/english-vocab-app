import { $, readJSON, writeJSON } from './lib/store.js';
import { notify } from './notice.js';

const key = 'folio:watermark:v1';
const modes = ['off', 'folio', 'text', 'image'];
const png = 'data:image/png;base64,';

export function watermarkSettings(saved) {
  return {
    mode: modes.includes(saved?.mode) ? saved.mode : 'off',
    text: typeof saved?.text === 'string' ? saved.text.slice(0, 36) : '',
    image: typeof saved?.image === 'string' && saved.image.startsWith(png) ? saved.image : '',
    opacity: Number.isFinite(saved?.opacity) ? Math.max(5, Math.min(35, saved.opacity)) : 13,
  };
}

let settings = watermarkSettings();
let stamp = null;
let revision = 0;

// 仅将水印本身绘制为透明图片，正文仍由浏览器排版和打印。
function drawLabel(text, logo) {
  const canvas = document.createElement('canvas');
  canvas.width = 1120;
  canvas.height = 300;
  const ctx = canvas.getContext('2d');
  const width = logo ? 745 : 1090;
  ctx.fillStyle = '#51483d';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  const family = logo ? 'Georgia, serif' : getComputedStyle(document.body).fontFamily;
  const font = size => (logo ? 'italic ' : '') + size + 'px ' + family;
  ctx.font = font(200);
  const size = Math.min(logo ? 245 : 174, 200 * width / Math.max(1,ctx.measureText(text).width));
  ctx.font = font(size);
  if (logo) {
    // 浅色图标在低透明度纸面上仍要能看清彩色笔画。
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    for (let i = 0; i < 4; i++) ctx.drawImage(logo, 140, 12, 276, 276);
    ctx.restore();
    ctx.fillText('Folio', 688, 161);
  } else {
    ctx.fillText(text, 560, 155);
  }
  return canvas.toDataURL('image/png');
}

async function loadImage(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

async function imageStamp(file) {
  if (!['image/png','image/webp','image/jpeg'].includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error('请选择 10 MB 以内的 PNG、WebP 或 JPEG 图片');
  }
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1200 / bitmap.width, 720 / bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } finally {
    bitmap.close();
  }
}

// 图片作为每一页的实际内容，关闭浏览器的“打印背景”也会保留。分页后重新放置。
export function paintWatermarks() {
  for (const page of document.querySelectorAll('#pages > .page')) {
    let layer = page.querySelector('.watermark');
    if (!stamp) { layer?.remove(); continue; }
    if (!layer) {
      layer = document.createElement('div');
      layer.className = 'watermark';
      layer.setAttribute('aria-hidden', 'true');
      page.prepend(layer);
    }
    if (layer.dataset.revision !== String(revision)) {
      layer.replaceChildren();
      for (let i = 0; i < 8; i++) {
        const img = stamp.cloneNode();
        img.alt = '';
        layer.append(img);
      }
      layer.dataset.revision = String(revision);
    }
    layer.style.opacity = String(settings.opacity / 100);
  }
}

export function mountWatermark($ = id=>document.getElementById(id)) {
  try { settings = watermarkSettings(readJSON(localStorage, key, null)); } catch { /* 隐私窗口 */ }
  ++revision;
  const text = $('wm-text'), file = $('wm-file'), slider = $('wm-opacity');
  const buttons = document.querySelectorAll('[data-watermark]');
  const info = $('wm-info');
  text.value = settings.text;
  slider.value = settings.opacity;
  let upload = 0;
  let logo;
  let warned = false;

  function save() {
    let ok = false;
    try { ok = writeJSON(localStorage, key, settings); } catch { /* 存储不可用 */ }
    if (!ok && !warned) { warned = true; notify('水印仅在本页生效，浏览器无法保存'); }
  }

  function controls() {
    const {mode, image, opacity} = settings;
    for (const button of buttons) {
      const active = button.dataset.watermark === mode;
      button.classList.toggle('on', active);
      button.setAttribute('aria-pressed', String(active));
    }
    text.hidden = mode !== 'text';
    $('wm-upload').hidden = mode !== 'image';
    $('wm-clear').hidden = !image;
    $('wm-file-label').textContent = image ? '更换图片' : '选择图片';
    $('wm-slider').hidden = mode === 'off';
    $('wm-level').textContent = mode === 'off' ? '' : opacity + '%';
  }

  async function update() {
    const id = ++revision;
    controls();
    stamp = null;
    paintWatermarks();
    const {mode, image} = settings;
    const label = settings.text.trim();
    const missing = mode === 'text' && !label || mode === 'image' && !image;
    $('btn-print').disabled = mode !== 'off';
    if (mode === 'off' || missing) {
      info.textContent = mode === 'off' ? '' : mode === 'text' ? '请输入水印文字，或关闭水印。' : '请选择 PNG、WebP 或 JPEG 图片，最大 10 MB。';
      return;
    }
    info.textContent = '正在准备水印…';
    try {
      let url = image;
      if (mode === 'folio') {
        logo ||= await loadImage('/public/icons/folio-mark.svg');
        url = drawLabel('Folio', logo);
      } else if (mode === 'text') url = drawLabel(label);
      const img = await loadImage(url);
      if (id !== revision) return;
      stamp = img;
      paintWatermarks();
      info.textContent = '每页均显示水印，PDF 正文可搜索。';
      $('btn-print').disabled = false;
    } catch {
      if (id === revision) info.textContent = '水印加载失败，请重新选择或关闭水印。';
    }
  }
  for (const button of buttons) button.onclick = () => {
    ++upload;
    settings.mode = button.dataset.watermark;
    save();
    update();
    if (!text.hidden) text.focus();
  };
  slider.oninput = () => {
    settings.opacity = Number(slider.value);
    controls();
    paintWatermarks();
  };
  slider.onchange = save;
  text.oninput = () => { settings.text = text.value; save(); update(); };
  $('wm-clear').onclick = () => {
    ++upload;
    settings.image = '';
    save();
    update();
  };
  file.onchange = async () => {
    const selected = file.files[0];
    if (!selected) return;
    const id = ++upload;
    file.value = '';
    $('btn-print').disabled = true;
    try {
      const image = await imageStamp(selected);
      if (id !== upload) return;
      settings.image = image;
      save();
      update();
    } catch (e) {
      if (id !== upload) return;
      $('btn-print').disabled = !stamp;
      notify(e.name === 'Error' ? e.message : '图片无法读取，请重新选择');
    }
  };
  update();
}
