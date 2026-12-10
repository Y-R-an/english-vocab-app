import { PROVIDER_PRESETS } from '/src/providers.js';
import { loadAiConfig, saveProvider, removeProvider, setActiveProvider, maskKey, presetOf } from '/public/ai-config.js';
import { backendAvailable } from '/public/runtime.js';

const $ = (id) => document.getElementById(id);
let editing = null;
let local = false;

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function render() {
  const cfg = loadAiConfig();
  const cloudOn = cfg.defaultProviderId === 'cloud';
  $('modes').querySelector('.mode').dataset.on = cloudOn ? '1' : '0';

  const list = $('list');
  list.innerHTML = '';
  for (const p of cfg.providers) {
    const card = document.createElement('div');
    card.className = 'card';
    card.dataset.on = cfg.defaultProviderId === p.id ? '1' : '0';
    card.innerHTML = '<div class="meta"><div class="name">' + esc(p.label) + (p.id === cfg.defaultProviderId ? ' <span class="pill">使用中</span>' : '') +
      '</div><div class="sub">' + esc(p.model) + ' · ' + esc(p.baseUrl) + ' · ' + esc(maskKey(p.apiKey)) +
      '</div></div><div class="acts"><button class="ghost" data-use="' + esc(p.id) + '">使用</button><button class="ghost" data-edit="' + esc(p.id) + '">编辑</button><button class="ghost" data-del="' + esc(p.id) + '">删除</button></div>';
    list.appendChild(card);
  }
  $('empty').hidden = cfg.providers.length > 0;
  $('empty').textContent = local && !cfg.providers.length
    ? '静态 PWA 没有云端账号。加一个自己的 API Key 就能用全部 AI 功能。'
    : '还没有添加。可以先用云端，或者加一个自己的 Key。';
  const cloud = document.querySelector('.mode[data-id="cloud"]');
  if (cloud) {
    cloud.disabled = local;
    const note = cloud.querySelector('.mode-note');
    const pill = cloud.querySelector('.pill');
    if (local) {
      if (note) note.textContent = '接口预留：静态 PWA 里没有后端，登录、积分和云端调用都要等部署后端后才启用。';
      if (pill) pill.textContent = '接口预留';
    }
  }
}

function openForm(p) {
  editing = p || null;
  $('form').hidden = false;
  $('form-title').textContent = p ? '编辑服务商' : '添加服务商';
  $('preset').value = p ? (presetOf(p.id) ? p.id : 'custom') : 'deepseek';
  $('label').value = p ? p.label : '';
  $('baseUrl').value = p ? p.baseUrl : '';
  $('model').value = p ? p.model : '';
  $('apiKey').value = p ? p.apiKey : '';
  $('priceIn').value = p && p.priceIn ? p.priceIn : '';
  $('priceOut').value = p && p.priceOut ? p.priceOut : '';
  if (!p) applyPreset('deepseek');
  $('preset-note').textContent = '';
  $('form').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function applyPreset(id) {
  const p = presetOf(id);
  if (!p || id === 'custom') {
    $('preset-note').textContent = p ? p.note : '';
    return;
  }
  $('label').value = p.label;
  $('baseUrl').value = p.baseUrl;
  $('model').value = p.model;
  $('priceIn').value = p.priceIn || '';
  $('priceOut').value = p.priceOut || '';
  $('preset-note').textContent = p.note || '';
}

$('preset').innerHTML = PROVIDER_PRESETS.map((p) => '<option value="' + p.id + '">' + esc(p.label) + '</option>').join('');
$('preset').addEventListener('change', (e) => applyPreset(e.target.value));

$('add').addEventListener('click', () => openForm(null));
$('close').addEventListener('click', () => { $('form').hidden = true; });
$('cancel').addEventListener('click', () => { $('form').hidden = true; });

$('modes').addEventListener('click', (e) => {
  const btn = e.target.closest('.mode');
  if (!btn) return;
  setActiveProvider(btn.dataset.id);
  render();
});

$('list').addEventListener('click', (e) => {
  const use = e.target.closest('[data-use]');
  if (use) { setActiveProvider(use.dataset.use); render(); return; }
  const del = e.target.closest('[data-del]');
  if (del) {
    if (confirm('删除这个服务商配置？Key 也会一起删掉。')) { removeProvider(del.dataset.del); render(); }
    return;
  }
  const edit = e.target.closest('[data-edit]');
  if (edit) {
    const p = loadAiConfig().providers.find((x) => x.id === edit.dataset.edit);
    if (p) openForm(p);
  }
});

$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  const preset = $('preset').value;
  const id = editing ? editing.id : (preset === 'custom' ? 'custom-' + Date.now().toString(36) : preset);
  const res = saveProvider({
    id,
    label: $('label').value,
    kind: 'openai-compatible',
    baseUrl: $('baseUrl').value,
    model: $('model').value,
    apiKey: $('apiKey').value,
    priceIn: Number($('priceIn').value || 0),
    priceOut: Number($('priceOut').value || 0),
  });
  if (!res.ok) { alert(res.error || '保存失败'); return; }
  $('form').hidden = true;
  render();
});

backendAvailable().then((ok) => {
  local = !ok;
  render();
});
render();
