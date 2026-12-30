import { SUBJECTS, subjectHref, subjectIcon } from './subjects.js';
import { initTheme } from './theme.js';

initTheme();

const grid = document.getElementById('subjects');
if (grid) {
  grid.innerHTML = SUBJECTS.map((subject) => {
    const href = subjectHref(subject);
    return '<a class="subject-card" href="' + href + '" data-subject="' + subject.subjectId + '">' +
      '<span class="subject-icon">' + subjectIcon(subject) + '</span>' +
      '<span class="subject-copy">' +
        '<span class="subject-name">' + subject.name + '</span>' +
        '<span class="subject-en">' + subject.englishName + '</span>' +
      '</span>' +
      '<svg class="subject-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6.5 18.5 12 13 17.5"/></svg>' +
      '<span class="subject-sr">进入' + subject.name + '工作台</span>' +
    '</a>';
  }).join('');
}
