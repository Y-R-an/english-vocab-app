#!/usr/bin/env node
// 从 ECDICT（MIT，npm 包 ecdict@0.0.4 内置 assets）生成两份精简数据：
//   src/data/gk.json     高考标签词条（tag 含 gk）：w 词形 / ph 音标 / tr 释义 / tag / bnc / frq / ex 变形
//   src/data/lemma.json  词形 -> 原形（lemma.en.txt，BNC 百万级语料整理，186k 词形）
//
// 取数方式：
//   npm pack ecdict --pack-destination /tmp && tar xzf /tmp/ecdict-0.0.4.tgz -C /tmp
//   node scripts/build-dict.mjs /tmp/package/assets
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const src = process.argv[2] || '/tmp/package/assets';
const outDir = path.join(root, 'src', 'data');

// 最小 CSV 解析：支持双引号包裹、"" 转义、字段内换行
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"') { quoted = true; continue; }
    if (ch === ',') { row.push(field); field = ''; continue; }
    if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; continue; }
    if (ch === '\r') continue;
    field += ch;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows;
}

const csvText = await readFile(path.join(src, 'ecdict.csv'), 'utf8');
const rows = parseCsv(csvText);
const header = rows.shift();
const col = Object.fromEntries(header.map((h, i) => [h, i]));

const gk = [];
for (const r of rows) {
  const tag = r[col.tag] || '';
  if (!tag.split(' ').includes('gk')) continue;
  const word = (r[col.word] || '').trim();
  if (!word || word.includes(' ')) continue;      // 词条只留单词，短语后续单独处理
  gk.push({
    w: word,
    ph: r[col.phonetic] || '',
    tr: (r[col.translation] || '').replace(/\r/g, ''),
    tag,
    bnc: Number(r[col.bnc]) || 0,
    frq: Number(r[col.frq]) || 0,
    ex: r[col.exchange] || '',
  });
}
gk.sort((a, b) => (a.frq || 1e9) - (b.frq || 1e9) || a.w.localeCompare(b.w));

// 第二份：所有带考试标签的词（中考/高考/四六级/考研/托福/雅思/GRE），存词性、频次和释义首行。
// 释义首行是为了让「不在高考词表里的词」也能出清单（选词台上 resilience 这类词要能显示中文）。
const wordPos = Object.create(null);
function posFromGloss(tr) {
  const head = String(tr || '').trim().slice(0, 12).toLowerCase();
  if (/^(vt|vi|v|aux)\./.test(head)) return 'v';
  if (/^n\./.test(head)) return 'n';
  if (/^(a|adj|s)\./.test(head)) return 'adj';
  if (/^(ad|adv|r)\./.test(head)) return 'adv';
  return null;
}
for (const r of rows) {
  const tag = r[col.tag] || '';
  if (!tag) continue;
  const word = (r[col.word] || '').trim();
  if (!word || word.includes(' ')) continue;
  const key = word.toLowerCase();
  if (key in wordPos) continue;
  const tr = String(r[col.translation] || '')
    .split(/\\n|\n|<br\s*\/?>/i)
    .map((s) => s.replace(/\\[rnt]/g, ' ').replace(/\s+/g, ' ').trim())
    .find(Boolean) || '';
  wordPos[key] = {
    p: posFromGloss(tr),
    t: tag.split(' ')[0],
    f: Number(r[col.frq]) || 0,
    g: tr.length > 72 ? tr.slice(0, 72) : tr,
  };
}

// lemma.en.txt：形如  be/4109826 -> is,was,are,were,'s,been,being
const lemmaText = await readFile(path.join(src, 'lemma.en.txt'), 'utf8');
const lemma = Object.create(null);
let groups = 0;
for (const line of lemmaText.split('\n')) {
  if (!line || line.startsWith(';')) continue;
  const arrow = line.indexOf('->');
  if (arrow < 0) continue;
  const left = line.slice(0, arrow).trim();
  const base = left.split('/')[0].trim().toLowerCase();
  if (!base) continue;
  groups++;
  lemma[base] = base;
  for (const form of line.slice(arrow + 2).split(',')) {
    const f = form.trim().toLowerCase();
    if (f && !(f in lemma)) lemma[f] = base;
  }
}

await mkdir(outDir, { recursive: true });
await writeFile(path.join(outDir, 'gk.json'), JSON.stringify(gk));
await writeFile(path.join(outDir, 'lemma.json'), JSON.stringify(lemma));
await writeFile(path.join(outDir, 'words.json'), JSON.stringify(wordPos));

const gkBytes = (await readFile(path.join(outDir, 'gk.json'))).length;
const lemmaBytes = (await readFile(path.join(outDir, 'lemma.json'))).length;
console.log('gk 词条', gk.length, '->', (gkBytes / 1024).toFixed(0) + ' KB');
console.log('lemma 组', groups, '词形', Object.keys(lemma).length, '->', (lemmaBytes / 1024 / 1024).toFixed(2) + ' MB');
const wordsBytes = (await readFile(path.join(outDir, 'words.json'))).length;
console.log('带标签词', Object.keys(wordPos).length, '->', (wordsBytes / 1024).toFixed(0) + ' KB');
