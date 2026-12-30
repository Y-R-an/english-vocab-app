import { cp, mkdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { SUBJECTS, LEGACY_SUBJECT_IDS } from '../public/subjects.js';

const root = resolve(import.meta.dirname, '..');
const out = join(root, 'dist-static');
const deploy = join(root, 'deploy', 'static');

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

for (const f of ['manifest.webmanifest', 'sw.js']) {
  await cp(join(root, f), join(out, f));
}
await cp(join(root, 'public'), join(out, 'public'), { recursive: true });
// All entry URLs serve the workspace directly, including existing bookmarks.
for (const entry of ['index.html', 'public/home.html']) {
  await cp(join(root, 'public/select.html'), join(out, entry));
}
await cp(join(root, 'src'), join(out, 'src'), { recursive: true });

// 每个学科一个真实目录，静态托管下直接访问 /subject/<id>/ 与刷新都能拿到壳。
const subjectIds = new Set([
  ...SUBJECTS.map((s) => s.subjectId),
  ...Object.keys(LEGACY_SUBJECT_IDS),
]);
for (const id of subjectIds) {
  const dir = join(out, 'subject', id);
  await mkdir(dir, { recursive: true });
  await cp(join(root, 'public', 'subject.html'), join(dir, 'index.html'));
}

// 旧的分词器 MVP 页面不属于 Folio，静态包里不带。
await rm(join(out, 'public', 'index.html'), { force: true });
await rm(join(out, 'public', 'app.js'), { force: true });

await cp(join(root, 'THIRD_PARTY_NOTICES.md'), join(out, 'third_party_notices.md'));

for (const f of ['_headers', '404.html', 'robots.txt']) {
  await cp(join(deploy, f), join(out, f));
}

console.log('static bundle ->', out);
