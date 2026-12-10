// 左上角圆形导航栈：历史记录 → 选词 → 考查 → 清单。
// 历史那颗按钮本来就是页面上已有的 #hist-toggle（抽屉按 id 绑定监听），
// 这里只把它搬进栈顶，再往下补三个链接，别的地方不动。
import { $ } from './lib/store.js';

const LINKS = [
  {
    key: 'select', href: '/public/select.html', label: '选词',
    icon: '<path d="M6 3.6 18.4 11l-5.1 1.5-1.6 5.3z" />',
  },
  {
    key: 'exam', href: '/public/exam.html', label: '考查',
    icon: '<circle cx="10.8" cy="10.8" r="5.4" /><path d="M14.9 14.9 20 20" />',
  },
  {
    key: 'sheet', href: '/public/sheet.html', label: '清单',
    icon: '<path d="M6.2 3.6h7.9L18.8 8.3v12.1H6.2z" /><path d="M14 3.8v4.6h4.6" /><path d="M9 13h6M9 16.4h4.2" />',
  },
];

export function mountPageNav({ active = '' } = {}) {
  if (document.getElementById('pagenav')) return null;
  const nav = document.createElement('nav');
  nav.className = 'pagenav';
  nav.id = 'pagenav';
  nav.setAttribute('aria-label', '页面导航');

  const toggle = $('hist-toggle');
  if (toggle) nav.append(toggle);

  nav.insertAdjacentHTML('beforeend', LINKS.map((it) => {
    const on = it.key === active ? ' aria-current="page"' : '';
    return '<a class="pagenav-link" href="' + it.href + '" title="' + it.label + '"' + on + '>' +
      '<svg viewBox="0 0 24 24" aria-hidden="true">' + it.icon + '</svg>' +
      '<span class="pagenav-sr">' + it.label + '</span>' +
      '</a>';
  }).join(''));

  document.body.append(nav);
  return nav;
}
