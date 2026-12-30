// 历史、首页各自独立，学习流程的三个链接共享导航底板。
import { $ } from './lib/store.js';

const LINKS = [
  {
    key: 'home', href: '/public/select.html?paste=1', label: '粘贴新文本',
    icon: '<path d="M4.5 10.6 12 4.4l7.5 6.2v9H4.5z" /><path d="M9.4 19.6v-5.2h5.2v5.2" />',
  },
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
  const existing = $('pagenav');
  if (existing) {
    const prev = existing.querySelector('[aria-current]');
    const next = existing.querySelector('[href="/public/'+active+'.html"]');
    if (prev && next && prev !== next) {
      prev.removeAttribute('aria-current');
      next.setAttribute('aria-current','page');
      next.parentElement.style.setProperty('--step', [...next.parentElement.children].indexOf(next));
    }
    return existing;
  }
  const nav = document.createElement('nav');
  nav.className = 'pagenav';
  nav.id = 'pagenav';
  nav.setAttribute('aria-label', '页面导航');

  const toggle = $('hist-toggle');
  if (toggle) nav.append(toggle);

  function link(it) {
    const on = it.key === active ? ' aria-current="page"' : '';
    const home = it.key === 'home' ? ' pagenav-home' : '';
    return '<a class="pagenav-link' + home + '" href="' + it.href + '" title="' + it.label + '"' + on + '>' +
      '<svg viewBox="0 0 24 24" aria-hidden="true">' + it.icon + '</svg>' +
      '<span class="pagenav-sr">' + it.label + '</span>' +
      '</a>';
  }
  const [home, ...steps] = LINKS;
  nav.insertAdjacentHTML('beforeend', link(home) +
    '<div class="pagenav-steps" role="group" aria-label="学习流程">' +
    steps.map(link).join('') + '</div>');

  nav.querySelector('.pagenav-steps').style.setProperty('--step',steps.findIndex(it=>it.key===active));
  document.body.append(nav);
  return nav;
}
