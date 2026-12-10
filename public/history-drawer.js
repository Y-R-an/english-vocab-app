// 历史抽屉：选词台 / 考查 / 清单共用一套 DOM 和交互。
// 左栏有两面：历史记录 / 设置。设置从右上角齿轮进入，由左上角的返回键回到历史记录，
// 点抽屉以外的任何地方都收起整个左栏（设置一起退出）。
import { $, esc } from './lib/store.js';
import { listHistory, countHistory, clearHistory } from './local-history.js';

const TOGGLE_HTML =
  '<button class="hist-toggle" id="hist-toggle" aria-label="打开历史记录" aria-expanded="false" aria-controls="history">' +
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h10" /></svg>' +
  '</button>';

const BACK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 5 7.5 12l7 7" /></svg>';
const GEAR_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true">' +
  '<circle cx="12" cy="12" r="3.1" />' +
  '<path d="M12 3.8v2.1M12 18.1v2.1M4.9 12h2.1M17 12h2.1M7 7l1.5 1.5M15.5 15.5 17 17M17 7l-1.5 1.5M8.5 15.5 7 17" />' +
  '</svg>';

const ASIDE_HTML =
  '<aside class="history" id="history" aria-hidden="true" aria-label="历史记录">' +
  '<button class="hist-back" id="hist-back" type="button" aria-label="返回历史记录" hidden>' + BACK_ICON + '</button>' +
  '<button class="hist-gear" id="hist-gear" type="button" aria-label="设置" aria-expanded="false">' + GEAR_ICON + '</button>' +
  '<div class="hist-view" id="hist-history-view">' +
  '<header class="history-head">' +
  '<div class="history-kicker">ARCHIVE</div>' +
  '<h2>历史记录</h2>' +
  '<p>点一个标题，翻到那一页</p>' +
  '</header>' +
  '<div class="history-list" id="history-list" aria-live="polite">' +
  '<div class="history-loading"><i></i><i></i><i></i></div>' +
  '</div>' +
  '<footer class="history-foot" id="history-foot"></footer>' +
  '</div>' +
  '<div class="hist-view hist-settings" id="hist-settings" hidden>' +
  '<header class="history-head hist-set-head">' +
  '<div class="history-kicker">SETTINGS</div>' +
  '<h2>设置</h2>' +
  '<p>这台设备上的服务与数据</p>' +
  '</header>' +
  '<div class="hist-set-body">' +
  '<section class="hist-set-sec">' +
  '<h3>AI 服务</h3>' +
  '<a class="hist-set-row" href="/public/ai.html"><span>模型与 Key</span><i aria-hidden="true">›</i></a>' +
  '</section>' +
  '<section class="hist-set-sec">' +
  '<h3>应用</h3>' +
  '<button class="hist-set-row" id="hist-about-btn" type="button" aria-expanded="false"><span>应用介绍</span><i aria-hidden="true">›</i></button>' +
  '<div class="hist-about" id="hist-about" hidden>' +
  '<p>Folio 把一段英文拆成词、短语和句型。选完排成一张能打印的默写清单。</p>' +
  '<p>不联网也能用。配了自己的 Key 才会调用 AI 补释义、标语法。</p>' +
  '</div>' +
  '<button class="hist-set-row" id="pwa-install" type="button" hidden><span>安装到桌面</span><i aria-hidden="true">›</i></button>' +
  '<a class="hist-set-row" href="mailto:hi@folio.app?subject=Folio%20%E5%8F%8D%E9%A6%88"><span>反馈</span><i aria-hidden="true">›</i></a>' +
  '<a class="hist-set-row" href="/public/legal.html"><span>法律信息</span><i aria-hidden="true">›</i></a>' +
  '</section>' +
  '<section class="hist-set-sec">' +
  '<h3>数据</h3>' +
  '<button class="hist-set-row hist-danger" id="hist-clear" type="button"><span>清空历史记录</span><i aria-hidden="true">›</i></button>' +
  '<p class="hist-set-note">只删这台设备上的归档，已经导出的 PDF 不受影响。</p>' +
  '</section>' +
  '<p class="hist-set-ver">Folio v0.7 · 本地优先</p>' +
  '</div>' +
  '</div>' +
  '</aside>';

// 抽屉最上方那颗「＋ 创建新清单」：点开先问一句要不要把手上这一份留在历史里
const NEW_BTN_HTML =
  '<button class="hist-new" id="hist-new" type="button">' +
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>' +
  '<span>创建新清单</span>' +
  '</button>';

const NEW_DLG_HTML =
  '<dialog class="hist-new-dlg" id="hist-new-dlg" aria-labelledby="hist-new-title">' +
  '<form method="dialog" class="hist-new-in">' +
  '<h3 id="hist-new-title">创建新清单</h3>' +
  '<p id="hist-new-ask">当前这一份要保留到历史记录里吗？</p>' +
  '<div class="hist-new-acts">' +
  '<button type="submit" value="cancel" class="hist-ghost">取消</button>' +
  '<button type="submit" value="discard" class="hist-ghost" id="hist-new-discard">不保留</button>' +
  '<button type="submit" value="keep" class="hist-primary" id="hist-new-keep">保留并存档</button>' +
  '</div>' +
  '</form>' +
  '</dialog>';

function histDate(ms) {
  const d = new Date(Number(ms) || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '.' + p(d.getMonth() + 1) + '.' + p(d.getDate());
}

export function mountHistoryDrawer(options = {}) {
  const onPick = typeof options.onPick === 'function' ? options.onPick : null;
  const onOpen = typeof options.onOpen === 'function' ? options.onOpen : null;
  const onClose = typeof options.onClose === 'function' ? options.onClose : null;
  const onCreate = typeof options.onCreate === 'function' ? options.onCreate : null;

  // 页面里没写抽屉 DOM 就由这里补上（选词台以前自己写了一份，现在统一走这里）
  if (!document.getElementById('hist-toggle')) {
    document.body.insertAdjacentHTML('afterbegin', TOGGLE_HTML + ASIDE_HTML);
  } else {
    if (!document.getElementById('hist-gear')) {
      document.getElementById('hist-toggle').insertAdjacentHTML('afterend', ASIDE_HTML);
    }
  }

  const toggleEl = $('hist-toggle');
  const rootEl = $('history');
  const historyView = $('hist-history-view');
  const settingsView = $('hist-settings');
  const gearBtn = $('hist-gear');
  const backBtn = $('hist-back');
  const listEl = $('history-list');
  const footEl = $('history-foot');

  // 「创建新清单」只在页面愿意接管新建流程时出现（选词台会先存一份，考查/清单直接回选词台）
  if (onCreate && historyView && !$('hist-new')) {
    historyView.insertAdjacentHTML('afterbegin', NEW_BTN_HTML);
    document.body.insertAdjacentHTML('beforeend', NEW_DLG_HTML);
  }
  const newBtn = $('hist-new');
  const newDlg = $('hist-new-dlg');
  const newAsk = $('hist-new-ask');
  const newKeep = $('hist-new-keep');
  const newDiscard = $('hist-new-discard');

  function openNew() {
    if (!onCreate || !newDlg) return;
    const keepCopy = options.keepCopy !== false;
    // 手上什么都没选时「保留」无从谈起：只留「取消 / 新建」
    const canKeep = keepCopy && (typeof options.canKeep === 'function' ? Boolean(options.canKeep()) : true);
    newKeep.hidden = !canKeep;
    // 没有「保留」这一项时，剩下那颗就是纯粹的「新建」
    newDiscard.textContent = keepCopy && canKeep ? '不保留' : '新建';
    newAsk.textContent = !keepCopy
      ? '新建会回到选词台，这一份已经在历史记录里。'
      : canKeep
        ? '当前这一份要保留到历史记录里吗？'
        : '还没选词，这一份没有内容可存。新建会回到空白选词台。';
    newDlg.returnValue = '';
    newDlg.showModal();
  }

  if (newBtn) newBtn.addEventListener('click', openNew);
  if (newDlg) {
    newDlg.addEventListener('close', () => {
      const kind = newDlg.returnValue;
      newDlg.returnValue = '';
      if (kind === 'keep' || kind === 'discard') onCreate(kind);
    });
  }

  const state = { open: false, settings: false, items: [], loaded: false, current: String(options.current || '') };

  function render() {
    if (!listEl) return;
    if (!state.items.length) {
      listEl.innerHTML = '<div class="history-empty">还没有保存过清单。<br>生成一份之后，它会带着文章标题出现在这里。<br>从上方「创建新清单」开始新的一页。</div>';
      if (footEl) footEl.textContent = '清单只存在这台设备上';
      return;
    }
    listEl.innerHTML = state.items.map((it, i) => {
      const no = String(i + 1).padStart(2, '0');
      const on = it.id === state.current ? ' on' : '';
      return '<button class="hist-item' + on + '" data-id="' + esc(it.id) + '" title="翻到这一页">' +
        '<span class="hist-no">' + no + '</span>' +
        '<span><span class="hist-title">' + esc(it.title || '未命名清单') + '</span>' +
        '<span class="hist-meta">' + histDate(it.updated_at || it.created_at) + '</span></span>' +
        '</button>';
    }).join('');
    if (footEl) footEl.textContent = '已保存 ' + state.items.length + ' 份 · 点标题翻页';
  }

  function refresh() {
    state.items = listHistory();
    state.loaded = true;
    render();
  }

  // 设置与历史共用这块左栏：切过去就是把内容换掉，不叠两层
  function showSettings(on) {
    const next = Boolean(on);
    if (next === state.settings) return;
    state.settings = next;
    document.body.classList.toggle('hist-settings', next);
    if (historyView) historyView.hidden = next;
    if (settingsView) settingsView.hidden = !next;
    if (gearBtn) {
      gearBtn.setAttribute('aria-expanded', String(next));
      gearBtn.hidden = next;
    }
    if (backBtn) backBtn.hidden = !next;
  }

  function setOpen(open) {
    const next = Boolean(open);
    if (next === state.open) return;
    state.open = next;
    document.body.classList.toggle('history-open', state.open);
    toggleEl.setAttribute('aria-expanded', String(state.open));
    toggleEl.setAttribute('aria-label', state.open ? '收起历史记录' : '打开历史记录');
    rootEl.setAttribute('aria-hidden', String(!state.open));
    if (state.open) {
      showSettings(false);
      refresh();
      if (onOpen) onOpen();
    } else {
      showSettings(false);
      if (onClose) onClose();
    }
  }

  toggleEl.addEventListener('click', () => setOpen(!state.open));
  if (gearBtn) gearBtn.addEventListener('click', () => showSettings(true));
  if (backBtn) backBtn.addEventListener('click', () => showSettings(false));

  // 点左栏以外的任何地方都收起（设置一起退出）。dialog 里的确认框不算「外面」。
  document.addEventListener('pointerdown', (e) => {
    if (!state.open) return;
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.closest('#history') || t.closest('#hist-toggle') || t.closest('dialog')) return;
    setOpen(false);
  }, true);

  document.addEventListener('keydown', (e) => {
    // 弹窗开着时 Esc 归弹窗（取消），别顺手把抽屉也收了
    if (e.key === 'Escape' && state.open && !(newDlg && newDlg.open)) setOpen(false);
  });

  listEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.hist-item');
    if (!btn || !listEl.contains(btn)) return;
    const id = btn.dataset.id;
    if (!id) return;
    if (state.current === id) { setOpen(false); return; }
    const item = state.items.find((it) => it.id === id) || { id };
    if (onPick) onPick(item, { close: () => setOpen(false) });
  });

  // 应用介绍：抽屉里就地展开，不另开一页
  const aboutBtn = $('hist-about-btn');
  const aboutBox = $('hist-about');
  if (aboutBtn && aboutBox) {
    aboutBtn.addEventListener('click', () => {
      const on = aboutBtn.getAttribute('aria-expanded') !== 'true';
      aboutBtn.setAttribute('aria-expanded', String(on));
      aboutBox.hidden = !on;
    });
  }

  // 清空历史：先问一句，清完把列表换成空态
  const clearBtn = $('hist-clear');
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      if (!countHistory()) return;
      if (!window.confirm('清空这台设备上的全部历史记录？已经导出的 PDF 不受影响。')) return;
      clearHistory();
      state.current = '';
      refresh();
    });
  }

  render();

  return {
    setOpen,
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggle: () => setOpen(!state.open),
    refresh,
    openNew,
    showSettings,
    setCurrent(id) { state.current = String(id || ''); if (state.loaded) render(); },
    get isOpen() { return state.open; },
    get inSettings() { return state.settings; },
    root: rootEl,
    toggleEl,
  };
}
