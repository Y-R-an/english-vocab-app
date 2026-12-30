// 学科导航的唯一配置源。只描述“怎么展示、怎么路由”，不承载领域数据。
// subjectId 带学段前缀；educationLevel / discipline 独立保存，后续可扩 u_ / p_。

export const SUBJECTS = Object.freeze([
  Object.freeze({ subjectId: 'h_chinese', educationLevel: 'high', discipline: 'chinese', name: '语文', englishName: 'Chinese', icon: 'book' }),
  Object.freeze({ subjectId: 'h_japanese', educationLevel: 'high', discipline: 'japanese', name: '日语', englishName: 'Japanese', icon: 'torii' }),
  Object.freeze({ subjectId: 'h_english', educationLevel: 'high', discipline: 'english', name: '英语', englishName: 'English', icon: 'letter' }),
  Object.freeze({ subjectId: 'h_mathematics', educationLevel: 'high', discipline: 'mathematics', name: '数学', englishName: 'Mathematics', icon: 'geometry' }),
  Object.freeze({ subjectId: 'h_physics', educationLevel: 'high', discipline: 'physics', name: '物理', englishName: 'Physics', icon: 'atom' }),
  Object.freeze({ subjectId: 'h_chemistry', educationLevel: 'high', discipline: 'chemistry', name: '化学', englishName: 'Chemistry', icon: 'flask' }),
  Object.freeze({ subjectId: 'h_biology', educationLevel: 'high', discipline: 'biology', name: '生物', englishName: 'Biology', icon: 'leaf' }),
  Object.freeze({ subjectId: 'h_history', educationLevel: 'high', discipline: 'history', name: '历史', englishName: 'History', icon: 'columns' }),
  Object.freeze({ subjectId: 'h_geography', educationLevel: 'high', discipline: 'geography', name: '地理', englishName: 'Geography', icon: 'globe' }),
  Object.freeze({ subjectId: 'h_politics', educationLevel: 'high', discipline: 'politics', name: '政治', englishName: 'Politics', icon: 'scales' }),
]);

export const SUBJECT_IDS = Object.freeze(SUBJECTS.map((s) => s.subjectId));

// 旧地址兼容：只做导航映射，不触碰任何数据。
export const LEGACY_SUBJECT_IDS = Object.freeze({ english: 'h_english' });

const ICONS = Object.freeze({
  book: '<path d="M4.5 5.5h5.6a2.4 2.4 0 0 1 2.4 2.4v11.3a2.4 2.4 0 0 0-2.4-2.4H4.5z"/><path d="M19.5 5.5h-5.6a2.4 2.4 0 0 0-2.4 2.4v11.3a2.4 2.4 0 0 1 2.4-2.4h5.6z"/>',
  geometry: '<path d="M4.5 19.5 19.5 19.5 4.5 4.5z"/><path d="M8.2 15.8h3.5v3.5"/>',
  letter: '<path d="M5 18.5 10.4 5h3.2L19 18.5M7.4 13.2h9.2"/>',
  torii: '<path d="M4 5.4c2.7-.7 5.4-1 8-1s5.3.3 8 1M6.6 5.9v2.4M17.4 5.9v2.4M4.8 10.6h14.4M7.8 10.6V20M16.2 10.6V20M9.7 10.6v2.2M14.3 10.6v2.2"/>',
  atom: '<circle cx="12" cy="12" r="1.5"/><ellipse cx="12" cy="12" rx="8.8" ry="3.6"/><ellipse cx="12" cy="12" rx="8.8" ry="3.6" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="8.8" ry="3.6" transform="rotate(120 12 12)"/>',
  flask: '<path d="M9 4.2h6M10.2 4.2v4.9l-4.6 8a1.9 1.9 0 0 0 1.7 2.9h9.4a1.9 1.9 0 0 0 1.7-2.9l-4.6-8V4.2"/><path d="M8.2 14.2h7.6"/>',
  leaf: '<path d="M19.6 4.4c-7.3.3-13 3.4-13 9.2a5.8 5.8 0 0 0 5.8 5.8c5.8 0 7.2-8.3 7.2-15z"/><path d="M4.4 19.6c3-5.4 6.8-8.4 11-10.5"/>',
  columns: '<path d="M3.5 6.2 12 4l8.5 2.2M4.5 9.5h15M6.4 9.5v6.8M10.4 9.5v6.8M13.6 9.5v6.8M17.6 9.5v6.8M4.2 19.2h15.6"/>',
  globe: '<circle cx="12" cy="12" r="8.4"/><path d="M3.6 12h16.8M12 3.6c2.3 2.3 3.4 5.1 3.4 8.4s-1.1 6.1-3.4 8.4c-2.3-2.3-3.4-5.1-3.4-8.4S9.7 5.9 12 3.6z"/>',
  scales: '<path d="M12 4v15.2M7.4 19.2h9.2M5.2 8.2h13.6M12 4 5.2 8.2M12 4l6.8 4.2"/><path d="M5.2 8.2 2.8 13.1h4.8zM18.8 8.2l-2.4 4.9h4.8z"/>',
});

export function normalizeSubjectId(raw) {
  const id = String(raw || '').trim().replace(/^\/+|\/+$/g, '').replace(/^subject\//, '');
  return LEGACY_SUBJECT_IDS[id] || id;
}

export function subjectIdFromPath(pathname, search) {
  const parts = String(pathname || '').split('/').filter(Boolean);
  const raw = parts[0] === 'subject'
    ? parts[1]
    : new URLSearchParams(search || '').get('subject');
  return normalizeSubjectId(raw);
}

export function getSubject(raw) {
  const id = normalizeSubjectId(raw);
  return SUBJECTS.find((s) => s.subjectId === id) || null;
}

export function subjectHref(subjectOrId) {
  const id = typeof subjectOrId === 'string' ? normalizeSubjectId(subjectOrId) : subjectOrId.subjectId;
  return '/subject/' + id + '/';
}

export function subjectIcon(subject) {
  return '<svg class="subject-glyph" viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[subject.icon] || '') + '</svg>';
}
