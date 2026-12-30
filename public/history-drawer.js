import {popover} from './toolbar.js';
// 历史抽屉：选词台 / 考查 / 清单共用一套 DOM 和交互。
// 左栏有两面：历史记录 / 设置。设置从右上角齿轮进入，由左上角的返回键回到历史记录，
// 返回、点击外部或 Esc 每次只退出一层。
import { $, esc } from './lib/store.js';
import { getHistory, saveHistory, listHistory, countHistory, clearHistory, deleteHistory, branchHistory } from './local-history.js';

const TOGGLE_HTML =
  '<button class="hist-toggle" id="hist-toggle" aria-label="打开历史记录" aria-expanded="false" aria-controls="history">' +
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h10" /></svg>' +
  '</button>';

const BACK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 5 7.5 12l7 7" /></svg>';
const GEAR_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true">' +
  '<path d="M9.75 4.62L10.25 2.75Q10.36 2.2 10.94 2.2L13.06 2.2Q13.64 2.2 13.75 2.75L14.25 4.62A7.72 7.72 0 0 1 15.63 5.19L17.3 4.22Q17.77 3.91 18.18 4.32L19.68 5.82Q20.09 6.23 19.78 6.7L18.81 8.37A7.72 7.72 0 0 1 19.38 9.75L21.25 10.25Q21.8 10.36 21.8 10.94L21.8 13.06Q21.8 13.64 21.25 13.75L19.38 14.25A7.72 7.72 0 0 1 18.81 15.63L19.78 17.3Q20.09 17.77 19.68 18.18L18.18 19.68Q17.77 20.09 17.3 19.78L15.63 18.81A7.72 7.72 0 0 1 14.25 19.38L13.75 21.25Q13.64 21.8 13.06 21.8L10.94 21.8Q10.36 21.8 10.25 21.25L9.75 19.38A7.72 7.72 0 0 1 8.37 18.81L6.7 19.78Q6.23 20.09 5.82 19.68L4.32 18.18Q3.91 17.77 4.22 17.3L5.19 15.63A7.72 7.72 0 0 1 4.62 14.25L2.75 13.75Q2.2 13.64 2.2 13.06L2.2 10.94Q2.2 10.36 2.75 10.25L4.62 9.75A7.72 7.72 0 0 1 5.19 8.37L4.22 6.7Q3.91 6.23 4.32 5.82L5.82 4.32Q6.23 3.91 6.7 4.22L8.37 5.19A7.72 7.72 0 0 1 9.75 4.62Z"/>' +
  '<circle cx="12" cy="12" r="3.35"/>' +
  '</svg>';

const ASIDE_HTML =
  '<aside class="history" id="history" aria-hidden="true" aria-label="历史记录">' +
  '<button class="hist-back" id="hist-back" type="button" aria-label="返回历史记录" hidden>' + BACK_ICON + '</button>' +
  '<button class="hist-gear" id="hist-gear" type="button" aria-label="设置" aria-expanded="false">' + GEAR_ICON + '</button>' +
  '<div class="hist-view" id="hist-history-view">' +
  '<header class="history-head">' +
  '<div class="history-kicker">ARCHIVE</div>' +
  '<h2>历史记录</h2>' +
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
  '</header>' +
  '<div class="hist-set-body">' +
  '<section class="hist-set-sec">' +
  '<h3>AI 服务</h3>' +
  '<a class="hist-set-row" href="/public/ai.html"><span>模型与 Key</span><i aria-hidden="true">›</i></a>' +
  '</section>' +
  '<section class="hist-set-sec">' +
  '<button type="button" class="hist-set-row" id="cost-detail">费用统计 <i>›</i></button>' +
  '<h3>应用</h3>' +
  '<label class="hist-set-row light-choice">词性环境光<input type="checkbox" id="light-enable"></label>' +
  '<label class="hist-set-row light-choice" hidden>倾斜视差（本次使用）<input type="checkbox" id="light-tilt"></label>' +
  '<button class="hist-set-row" id="guide-replay" type="button"><span>回放使用引导</span><i aria-hidden="true">›</i></button>' +
  '<button class="hist-set-row" id="pwa-install" type="button" hidden><span>安装到桌面</span><i aria-hidden="true">›</i></button>' +
  '<a class="hist-set-row" href="mailto:hi@folio.app?subject=Folio%20%E5%8F%8D%E9%A6%88"><span>反馈</span><i aria-hidden="true">›</i></a>' +
  '<a class="hist-set-row" href="/public/legal.html"><span>法律信息</span><i aria-hidden="true">›</i></a>' +
  '</section>' +
  '<section class="hist-set-sec">' +
  '<h3>数据</h3>' +
  '<button class="hist-set-row hist-danger" id="hist-clear" type="button"><span>清空历史记录</span><i aria-hidden="true">›</i></button>' +
  '</section>' +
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
  return d.getFullYear() + '.' + p(d.getMonth() + 1) + '.' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

let sharedDrawer;
export function mountHistoryDrawer(options = {}) {
  if (!sharedDrawer) sharedDrawer = createDrawer(options);
  let id = options.current || '';
  const activate = () => sharedDrawer.bind(options,id);
  activate();
  return {...sharedDrawer, activate,
    get isOpen(){return sharedDrawer.isOpen},
    get inSettings(){return sharedDrawer.inSettings},
    setCurrent(value){ id=value; sharedDrawer.setCurrent(value); },
  };
}
function createDrawer(options) {
  const onPick = (...args) => options.onPick?.(...args);
  const onOpen = (...args) => options.onOpen?.(...args);
  const onClose = (...args) => options.onClose?.(...args);
  const onCreate = (...args) => options.onCreate?.(...args);

  // 页面里没写抽屉 DOM 就由这里补上（选词台以前自己写了一份，现在统一走这里）
  if (!document.getElementById('hist-toggle')) {
    document.body.insertAdjacentHTML('afterbegin', TOGGLE_HTML + ASIDE_HTML);
  } else {
    if (!document.getElementById('hist-gear')) {
      document.getElementById('hist-toggle').insertAdjacentHTML('afterend', ASIDE_HTML);
    }
  }

  addEventListener('folio-settings-return',()=>setOpen(false));
  const toggleEl = $('hist-toggle');
  const rootEl = $('history');
  // 隔离设置外的点击，避免返回历史时同时触发底下的选词或导航。
  const backdrop = document.createElement('div');
  backdrop.className = 'hist-settings-backdrop';
  backdrop.hidden = true;
  rootEl.before(backdrop);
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
      ? '新建会回到空白选词台，未存档的改动不会保留。'
      : canKeep
        ? (state.current ? '保留并存档将更新当前版本。要保存这次修改吗？' : '要把当前清单存入历史记录吗？')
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

  $('cost-detail').onclick=()=>import('./ledger.js').then(m=>m.showLedger(()=>setOpen(false)));
  const state = { open: false, settings: false, items: [], loaded: false, current: String(options.current || '') };

  function render() {
    if (!listEl) return;
    if (!state.items.length) {
      listEl.innerHTML = '<div class="history-empty">还没有保存过清单。<br>生成一份之后，它会带着文章标题出现在这里。<br>从上方「创建新清单」开始新的一页。</div>';
      if (footEl) footEl.textContent = '清单只存在这台设备上';
      return;
    }
    listEl.innerHTML = state.items.map(it => {
      const id = esc(it.id);
      const title = esc(it.title);
      const version = (it.branchOf ? '分支 ' : '版本 ') + esc(it.id.slice(-5).toUpperCase());
      const [w, p, s] = it.counts;
      return '<div class="hist-row">' +
        '<button type="button" class="hist-item' + (it.id === state.current ? ' on' : '') + '" data-id="' + id + '">' +
        '<span class="hist-title">' + title + '</span>' +
        '<span class="hist-summary"><span class="hist-version' + (it.branchOf ? ' branch' : '') + '">' + version + '</span>' +
        '<span>' + w + ' 词 · ' + p + ' 短语 · ' + s + ' 句</span></span>' +
        '<span class="hist-meta">最后修改 ' + histDate(it.updated_at || it.created_at) + '</span></button>' +
        '<div class="hist-tools">' +
        '<button type="button" data-rename="' + id + '" title="修改标题" aria-label="修改标题">✎</button>' +
        '<button type="button" data-branch="' + id + '" aria-label="将「' + title + '」另存为分支" title="另存为独立分支">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="5" r="2.5"/><circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="5" r="2.5"/><path d="M6 7.5v9M18 7.5c0 7-12 2-12 9"/></svg></button>' +
        '<button type="button" data-delete="' + id + '" aria-label="删除「' + title + '」" title="删除此版本">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 6.5h17M9 6V3.5h6V6M6 7l1 13h10l1-13M10 10v7M14 10v7"/></svg></button>' +
        '</div></div>';
    }).join('');
    if (footEl) footEl.textContent = '已保存 ' + state.items.length + ' 份 · 仅存于此设备';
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
    backdrop.hidden = !next;
    document.body.classList.toggle('hist-settings', next);
    if (historyView) historyView.hidden = next;
    if (settingsView) settingsView.hidden = !next;
    if (gearBtn) {
      gearBtn.setAttribute('aria-expanded', String(next));
      gearBtn.hidden = next;
    }
    if (backBtn) backBtn.hidden = !next;
    if (state.open) (next ? backBtn : gearBtn)?.focus({ preventScroll: true });
  }

  function setOpen(open) {
    const next = Boolean(open);
    if (next === state.open) return;
    state.open = next;
    document.body.classList.toggle('archive-open', state.open);
    toggleEl.setAttribute('aria-expanded', String(state.open));
    toggleEl.setAttribute('aria-label', state.open ? '收起历史记录' : '打开历史记录');
    rootEl.setAttribute('aria-hidden', String(!state.open));
    popover(toggleEl,rootEl,state.open,()=>setOpen(false));
    if (state.open) {
      showSettings(false);
      refresh();
      if (onOpen) onOpen();
    } else {
      showSettings(false);
      if (onClose) onClose();
    }
  }

  function backOneLevel() {
    if (state.settings) showSettings(false);
    else setOpen(false);
  }

  toggleEl.addEventListener('click', () => state.open ? backOneLevel() : setOpen(true));
  if (gearBtn) gearBtn.addEventListener('click', () => showSettings(true));
  if (backBtn) backBtn.addEventListener('click', backOneLevel);
  backdrop.addEventListener('click', backOneLevel);

  // 弹窗内的点击和 Esc 交给弹窗处理。
  document.addEventListener('pointerdown', (e) => {
    if (!state.open) return;
    const t = e.target;
    if (!(t instanceof Element) || t === backdrop) return;
    if (t.closest('#history') || t.closest('#hist-toggle') || t.closest('dialog')) return;
    backOneLevel();
  }, true);

  document.addEventListener('keydown', (e) => {
    // 弹窗开着时 Esc 归弹窗（取消），别顺手把抽屉也收了
    if (e.key === 'Escape' && state.open && !document.querySelector('dialog[open]')) backOneLevel();
  });

  listEl.addEventListener('click', (e) => {
    const rename = e.target.closest('[data-rename]');
    if (rename) {
      const id = rename.dataset.rename, item = getHistory(id);
      if (!item) return;
      const title = prompt('修改清单标题',item.title)?.trim().slice(0,120);
      if (!title || title===item.title) return;
      try {
        saveHistory({id,title,payload:{...item.payload,printTitle:title}});
        announceTitle(id,title);
        state.items=listHistory(); render();
      } catch (err) { alert(err.message); }
      return;
    }
    const action = e.target.closest('[data-delete], [data-branch]');
    if (action) {
      const id = action.dataset.delete || action.dataset.branch;
      const item = state.items.find(it => it.id === id);
      if (!item) return;
      const label = '「' + item.title + '」' + (item.branchOf ? '（分支 ' : '（版本 ') + id.slice(-5).toUpperCase() + '）';
      if (action.dataset.delete) {
        const note = state.current === id ? '当前页面仍可编辑，再次存档会创建新记录。' : '';
        if (!window.confirm('删除' + label + '？此操作无法撤销。' + note + '其他版本与已导出的 PDF 不受影响。')) return;
        if (!deleteHistory(id)) { window.alert('删除失败，请检查浏览器存储权限。'); return; }
        if (state.current === id) state.current = '';
        refresh();
      } else {
        if (!window.confirm('将' + label + '的已保存内容另存为独立分支？新分支与原版互不影响。创建后点击新分支即可编辑。')) return;
        try {
          const copy = branchHistory(id);
          refresh();
          listEl.scrollTop = 0;
          footEl.textContent = '已创建分支 ' + copy.id.slice(-5).toUpperCase() + ' · 点击首条开始编辑';
        } catch (err) { window.alert(err.message); }
      }
      return;
    }
    const btn = e.target.closest('.hist-item');
    if (!btn || !listEl.contains(btn)) return;
    const id = btn.dataset.id;
    if (!id) return;
    if (state.current === id) { setOpen(false); return; }
    const item = state.items.find((it) => it.id === id) || { id };
    if (onPick) onPick(item, { close: () => setOpen(false) });
  });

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

  rootEl.classList.add('tool-pop');
  render();

  return {
    setOpen,
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggle: () => setOpen(!state.open),
    refresh,
    openNew,
    showSettings,
    bind(next,id) { options=next; this.setCurrent(id); },
    setCurrent(id) { state.current = String(id || ''); if (state.loaded) render(); },
    get isOpen() { return state.open; },
    get inSettings() { return state.settings; },
    root: rootEl,
    toggleEl,
  };
}

import {loadSelectDraft,saveSelectDraft} from './flow.js';
function announceTitle(id,title) {
  const draft=loadSelectDraft();
  if (draft?.payload?.historyId===id) {draft.payload.printTitle=title;saveSelectDraft(draft);}
  for (const key of ['sheet-v1','exam-v1']) {
    const data=JSON.parse(sessionStorage.getItem(key)||'null');
    if (data?.historyId===id) {data.printTitle=title; sessionStorage.setItem(key,JSON.stringify(data));}
  }
  window.dispatchEvent(new CustomEvent('folio-title',{detail:{id,title}}));
}
window.addEventListener('storage',e=>{
  if (!e.newValue || !e.oldValue || !e.key?.startsWith('evs-history-item-v1:')) return;
  try {
    const rec=JSON.parse(e.newValue);
    if(rec?.payload && rec.id && rec.title!==JSON.parse(e.oldValue).title) announceTitle(rec.id,rec.title);
  } catch {}
});

// 保留工作页的原始 DOM、焦点、任务及未提交输入。
document.addEventListener('click',e=>{
  const a=e.target.closest('a[href]');
  if (!a || a.origin!==location.origin || !['/public/ai.html','/public/legal.html'].includes(a.pathname)) return;
  e.preventDefault(); e.stopPropagation();
  const panel=document.createElement('dialog');
  panel.className='settings-frame';
  const frame=document.createElement('iframe');
  frame.title='设置'; frame.src=a.href;
  frame.onload=()=>{
    const doc=frame.contentDocument;
    const back=doc?.querySelector('.plain-back');
    if(back)back.setAttribute('aria-label','返回工作页');
    back?.addEventListener('click',ev=>{ev.preventDefault();panel.close()});
    doc?.addEventListener('keydown',ev=>{if(ev.key==='Escape' && !doc.querySelector('dialog[open]'))panel.close()});
  };
  panel.onclose=()=>{panel.remove();window.dispatchEvent(new Event('folio-settings-return'))};
  const close=document.createElement('button');
  close.type='button';close.className='settings-close';close.textContent='×';close.setAttribute('aria-label','返回工作页');
  close.onclick=()=>panel.close();
  panel.append(frame,close);document.body.append(panel);panel.showModal();
},true);

