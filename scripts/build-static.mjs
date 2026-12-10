import { cp, mkdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const out = join(root, 'dist-static');
const deploy = join(root, 'deploy', 'static');

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

for (const f of ['index.html', 'manifest.webmanifest', 'sw.js']) {
  await cp(join(root, f), join(out, f));
}
await cp(join(root, 'public'), join(out, 'public'), { recursive: true });
await cp(join(root, 'src'), join(out, 'src'), { recursive: true });

// 旧的分词器 MVP 页面不属于 Folio，静态包里不带。
await rm(join(out, 'public', 'index.html'), { force: true });
await rm(join(out, 'public', 'app.js'), { force: true });

for (const f of ['_headers', '404.html', 'robots.txt']) {
  await cp(join(deploy, f), join(out, f));
}

console.log('static bundle ->', out);
