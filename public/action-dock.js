// 右下角圆角按钮坞的开合：一颗按钮管一块小面板。
// 页面自己写按钮和面板（按钮挂 data-pop="面板 id"），这里只管
// aria-expanded / hidden 的同步：点同一颗收起、点另一颗换开、点外面或 Esc 全收。
function close(btn) {
  const panel = document.getElementById(btn.getAttribute('data-pop'));
  if (panel) panel.hidden = true;
  btn.setAttribute('aria-expanded', 'false');
}

function closeAll(root) {
  for (const btn of root.querySelectorAll('[data-pop][aria-expanded="true"]')) close(btn);
}

export function mountActionDock(root = document) {
  for (const btn of root.querySelectorAll('[data-pop]')) {
    btn.setAttribute('aria-expanded', 'false');
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const panel = document.getElementById(btn.getAttribute('data-pop'));
      if (!panel) return;
      const open = btn.getAttribute('aria-expanded') === 'true';
      closeAll(root);
      if (!open) {
        panel.hidden = false;
        btn.setAttribute('aria-expanded', 'true');
      }
    });
  }
  // 面板里的点击不关：里面的「全选」「打印」还在用
  document.addEventListener('click', (e) => {
    if (e.target.closest && e.target.closest('.act-pop')) return;
    closeAll(root);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAll(root);
  });
}
