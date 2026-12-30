import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  SUBJECTS,
  SUBJECT_IDS,
  LEGACY_SUBJECT_IDS,
  getSubject,
  normalizeSubjectId,
  subjectHref,
  subjectIcon,
  subjectIdFromPath,
} from '../public/subjects.js';

const root = new URL('..', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

const NAMES = {
  h_chinese: '语文',
  h_japanese: '日语',
  h_english: '英语',
  h_mathematics: '数学',
  h_physics: '物理',
  h_chemistry: '化学',
  h_biology: '生物',
  h_history: '历史',
  h_geography: '地理',
  h_politics: '政治',
};

test('十门高中学科：稳定 ID、唯一、学段与学科字段分离', () => {
  assert.equal(SUBJECTS.length, 10);
  assert.deepEqual(new Set(SUBJECT_IDS).size, 10);
  assert.deepEqual(SUBJECT_IDS, Object.keys(NAMES));
  for (const subject of SUBJECTS) {
    assert.match(subject.subjectId, /^h_[a-z]+$/);
    assert.equal(subject.educationLevel, 'high');
    assert.equal(subject.subjectId, 'h_' + subject.discipline);
    assert.equal(subject.name, NAMES[subject.subjectId]);
    assert.ok(subject.englishName);
    assert.ok(subject.icon);
    assert.ok(Object.isFrozen(subject));
  }
});

test('旧 english 地址映射到 h_english，且不改变展示名', () => {
  assert.equal(LEGACY_SUBJECT_IDS.english, 'h_english');
  assert.equal(normalizeSubjectId('english'), 'h_english');
  assert.equal(normalizeSubjectId('/h_physics/'), 'h_physics');
  assert.equal(getSubject('english').name, '英语');
  assert.equal(getSubject('h_english').name, '英语');
  assert.equal(getSubject('not-a-subject'), null);
});

test('学科路由支持直达、尾斜杠、刷新与旧的 query 入口', () => {
  assert.equal(subjectIdFromPath('/subject/h_mathematics/', ''), 'h_mathematics');
  assert.equal(subjectIdFromPath('/subject/h_biology', ''), 'h_biology');
  assert.equal(subjectIdFromPath('/public/subject.html', '?subject=h_history'), 'h_history');
  assert.equal(subjectIdFromPath('/subject/english/', ''), 'h_english');
  assert.equal(subjectIdFromPath('/subject/unknown/', ''), 'unknown');
});

test('学科链接与图标由配置生成', () => {
  assert.equal(subjectHref('h_chemistry'), '/subject/h_chemistry/');
  assert.equal(subjectHref(getSubject('h_chemistry')), '/subject/h_chemistry/');
  const svg = subjectIcon(getSubject('h_chemistry'));
  assert.match(svg, /^<svg class="subject-glyph"/);
  assert.match(svg, /<path/);
  assert.match(svg, /aria-hidden="true"/);
});

test('首页进入英语选词台，不显示学科选择', async () => {
  const html = await read('public/select.html');
  for(const path of ['index.html', 'public/home.html']) {
    assert.equal(await read(path), html);
  }
  assert.match(html, /id="stage"/);
  assert.doesNotMatch(html, /http-equiv="refresh"|subjects|home\.js/i);
});

test('十学科工作台共用壳，英语保留原有功能入口', async () => {
  const shell = await read('public/subject.html');
  assert.match(shell, /id="subject-name"/);
  assert.match(shell, /id="ws-blank"/);
  assert.match(shell, /\/public\/subject\.js/);

  const script = await read('public/subject.js');
  assert.match(script, /h_english/);
  assert.match(script, /\/public\/select\.html/);
});

test('现有英语页面导航保留直接粘贴入口，窄屏保留全部按钮并横排', async () => {
  const js = await read('public/pagenav.js');
  const css = await read('public/pagenav.css');
  assert.match(js, /key: 'home'/);
  assert.match(js, /href: '\/public\/select\.html\?paste=1'/);
  assert.match(js, /pagenav-home/);
  assert.doesNotMatch(css, /\.pagenav-link \{ display: none; \}/);
  assert.match(css, /flex-direction: var\(--corner-direction\)/);
  assert.match(await read('public/flow.css'), /@media screen and \(width < 904px\), screen and \(orientation:portrait\)[\s\S]*?--corner-direction: row;/);
});

test('选词台先进入考查，导航到清单时自动保存',async()=>{
  const select=await read('public/select.js'),workspace=await read('public/workspace.js');
  assert.match(select,/view.guard=[^]*enterExam\(\)/);
  assert.match(workspace,/await current.prepareSheet\(\)/);
  assert.match(workspace,/id==='sheet' && !approved\(\)/);
  assert.match(await read('public/exam.js'),/confirmSelection\(exam.usageId/);
  assert.doesNotMatch(await read('public/select.html'),/id="cta"/);
});

test('PWA 清单与 service worker 覆盖新入口和十条学科路由', async () => {
  const manifest = JSON.parse(await read('manifest.webmanifest'));
  assert.equal(manifest.start_url, '/');
  assert.match(manifest.name, /英语/);

  const sw = await read('sw.js');
  assert.match(sw, /evs-pwa-v\d+/);
  assert.match(sw, /\/public\/folio-design\.css/);
  assert.match(sw, /\/public\/chinese\.html/);
  assert.match(sw, /\/public\/chinese\.css/);
  assert.match(sw, /\/public\/chinese\.js/);
  assert.match(sw, /\/src\/chinese\/engine\.js/);
  assert.match(sw, /\/public\/japanese\.js/);
  assert.match(sw, /\/src\/japanese\/ai\.js/);
  assert.match(sw, /\/src\/japanese\/romaji\.js/);
  for (const id of SUBJECT_IDS) {
    assert.match(sw, new RegExp('/subject/' + id + '/'));
  }
  assert.match(sw, /\/public\/subjects\.js/);
});

test('学习流程共用底板，首页独立，当前页保留可访问高亮', async () => {
  const js = await read('public/pagenav.js');
  assert.match(js, /link\(home\) \+[\s\S]*class="pagenav-steps"[\s\S]*steps\.map\(link\)/);
  assert.match(js, /aria-current="page"/);
  assert.match(await read('public/pagenav.css'), /\.pagenav-steps \[aria-current=page\]/);
});
