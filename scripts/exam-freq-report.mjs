#!/usr/bin/env node
/**
 * 看一眼真题词频表：覆盖了多少、最常考什么、课标词占多少。
 *
 * 用法：node scripts/exam-freq-report.mjs [topN]
 */
import fs from 'node:fs';
import path from 'node:path';
import { CLOSED } from '../src/lexicon.js';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const freqPath = path.join(root, 'src/data/exam-freq.json');
const gkPath = path.join(root, 'src/data/gk.json');
const topN = Math.max(10, Math.min(100, Number(process.argv[2]) || 30));

const data = JSON.parse(fs.readFileSync(freqPath, 'utf8'));
const gk = new Set(JSON.parse(fs.readFileSync(gkPath, 'utf8')).map((x) => x.w));
const words = data.words;
const entries = Object.entries(words);
const total = data.meta.tokens;

const gkEntries = entries.filter(([w]) => gk.has(w));
const gkTokens = gkEntries.reduce((s, [, e]) => s + e.count, 0);
const outside = entries.filter(([w]) => !gk.has(w));

const content = entries.filter(([w]) => !CLOSED.has(w));
const top = content.slice(0, topN);

const pct = (n) => (n / total * 100).toFixed(1) + '%';
const years = (e) => Object.keys(e.years).length;

console.log('文件', data.meta.source.name, '·', data.meta.sections.join(' + '), '·', data.meta.years.from + '-' + data.meta.years.to);
console.log('语料', data.meta.files, '个文件 /', data.meta.passages, '篇正文 /', total.toLocaleString(), '个词次 /', entries.length.toLocaleString(), '个不同词');
console.log('课标词覆盖', gkEntries.length + '/' + gk.size, '(' + (gkEntries.length / gk.size * 100).toFixed(1) + '%)', '· 占语料', pct(gkTokens));
console.log('课标外词', outside.length, '个 · 占语料', pct(total - gkTokens));
console.log('');
console.log('最常考内容词（已去掉冠词/介词/代词/连词/助动词/情态动词）');
for (const [w, e] of top) {
  const forms = Object.keys(e.forms).filter((f) => f !== w).slice(0, 3);
  console.log(
    String(e.count).padStart(4),
    w.padEnd(16),
    (e.passages + '篇').padEnd(6),
    (years(e) + '年').padEnd(4),
    e.first + '-' + e.last,
    forms.length ? '形式 ' + forms.join('/') : ''
  );
}
console.log('');
console.log('抽样：story / people / more');
for (const w of ['story', 'people', 'more']) {
  const e = words[w];
  if (e) console.log(w, JSON.stringify({ count: e.count, passages: e.passages, years: years(e), forms: e.forms }));
}
console.log('');
console.log('许可：' + data.meta.source.license);
