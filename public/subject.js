import { getSubject, subjectHref, subjectIcon, subjectIdFromPath } from './subjects.js';
import { initTheme } from './theme.js';

initTheme();

const LEVEL_NAMES = Object.freeze({ high: '高中' });
const parts = location.pathname.split('/').filter(Boolean);
const subject = getSubject(subjectIdFromPath(location.pathname, location.search));

if (!subject) {
  document.title = '未找到学科 · Folio';
  document.body.dataset.state = 'missing';
  document.getElementById('subject-name').textContent = '未找到学科';
  document.getElementById('subject-level').textContent = '这个地址没有对应的学科';
  document.getElementById('subject-en').textContent = '';
  document.getElementById('ws-blank').hidden = true;
} else {
  if (parts[0] === 'subject' && parts[1] !== subject.subjectId) {
    history.replaceState(null, '', subjectHref(subject));
  }

  const level = LEVEL_NAMES[subject.educationLevel] || '高中';
  document.title = subject.name + ' · Folio';
  document.body.dataset.subject = subject.subjectId;
  document.body.dataset.educationLevel = subject.educationLevel;
  document.getElementById('subject-icon').innerHTML = subjectIcon(subject);
  document.getElementById('subject-name').textContent = subject.name;
  document.getElementById('subject-level').textContent = level + ' · 学科工作台';
  document.getElementById('subject-en').textContent = subject.englishName;

  if (subject.subjectId === 'h_english') {
    document.getElementById('subject-tool').innerHTML =
      '<div class="ws-existing">' +
        '<p>英语选词台已经可用。</p>' +
        '<a class="ws-tool" href="/public/select.html">打开英语选词台' +
          '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6.5 18.5 12 13 17.5"/></svg>' +
        '</a>' +
      '</div>';
  } else if (subject.subjectId === 'h_chinese') {
    document.getElementById('subject-tool').innerHTML =
      '<div class="ws-existing">' +
        '<p>语文工作台已经可用：选字、词或句子，看语境义与文法。</p>' +
        '<a class="ws-tool" href="/public/chinese.html">打开语文工作台' +
          '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6.5 18.5 12 13 17.5"/></svg>' +
        '</a>' +
      '</div>';
  } else if (subject.subjectId === 'h_japanese') {
    document.getElementById('subject-tool').innerHTML =
      '<div class="ws-existing">' +
        '<p>精读课文、查假名和释义，把选中的词句做成背诵或默写清单。</p>' +
        '<a class="ws-tool" href="/public/japanese.html">打开日语精读台' +
          '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6.5 18.5 12 13 17.5"/></svg>' +
        '</a>' +
      '</div>';
  }
}

