#!/usr/bin/env node
// 从 ECDICT（MIT，npm 包 ecdict@0.0.4 内置 assets）生成三份精简数据：
//   src/data/gk.json     高考标签词条（tag 含 gk）：w 词形 / ph 音标 / tr 释义 / tag / bnc / frq / ex 变形
//   src/data/lemma.json  词形 -> 原形（lemma.en.txt，BNC 百万级语料整理，186k 词形）
//   src/data/words.json  所有带考试标签的单词：p 词性 / t 全部考试标签 / f 频次 / g 释义首行
//
// 考试标签：ECDICT 自带 zk / gk / cet4 / cet6 / ky / toefl / ielts / gre；
// 专四、专八 ECDICT 没有，来自 KyleBing/english-vocabulary（BSD-3-Clause）的专四/专八词表，
// 已压缩成 scripts/sources/tem4.json、tem8.json。只有 headWord 与词性、中文释义，不含例句。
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
const sourceDir = path.join(root, 'scripts', 'sources');

// 展示顺序：从低学段到高学段；tagShort 与界面上的考试下拉都按这个顺序
const EXAM_ORDER = ['zk', 'gk', 'cet4', 'cet6', 'ky', 'tem4', 'tem8', 'toefl', 'ielts', 'gre'];
const sortTags = (set) => {
  const known = EXAM_ORDER.filter((t) => set.has(t));
  const extra = [...set].filter((t) => !EXAM_ORDER.includes(t)).sort();
  return known.concat(extra);
};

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

function posFromGloss(tr) {
  const head = String(tr || '').trim().slice(0, 12).toLowerCase();
  if (/^(vt|vi|v|aux)\./.test(head)) return 'v';
  if (/^n\./.test(head)) return 'n';
  if (/^(a|adj|s)\./.test(head)) return 'adj';
  if (/^(ad|adv|r)\./.test(head)) return 'adv';
  if (/^prep\./.test(head)) return 'prep';
  if (/^conj\./.test(head)) return 'conj';
  if (/^pron\./.test(head)) return 'pron';
  if (/^num\./.test(head)) return 'num';
  return null;
}

function firstGloss(tr, maxLen = 72) {
  const line = String(tr || '')
    .split(/\\n|\n|<br\s*\/?>/i)
    .map((s) => s.replace(/\\[rnt]/g, ' ').replace(/\s+/g, ' ').trim())
    .find(Boolean) || '';
  return line.length > maxLen ? line.slice(0, maxLen) : line;
}

const csvText = await readFile(path.join(src, 'ecdict.csv'), 'utf8');
const rows = parseCsv(csvText);
const header = rows.shift();
const col = Object.fromEntries(header.map((h, i) => [h, i]));

// 一次扫描，同时收：每个词的完整标签集合，以及所有词的原始行（给专四/专八补释义用）
const rowByWord = new Map();
const tagSets = new Map();
for (const r of rows) {
  const word = (r[col.word] || '').trim();
  if (!word || word.includes(' ')) continue;      // 词条只留单词，短语后续单独处理
  const key = word.toLowerCase();
  if (!rowByWord.has(key)) rowByWord.set(key, r);
  const tags = (r[col.tag] || '').split(/\s+/).filter(Boolean);
  if (!tags.length) continue;
  if (!tagSets.has(key)) tagSets.set(key, new Set());
  for (const t of tags) tagSets.get(key).add(t);
}

// 专四、专八：BSD-3-Clause 词表，只取词形、词性、中文释义
const temByWord = new Map();
for (const [tag, file] of [['tem4', 'tem4.json'], ['tem8', 'tem8.json']]) {
  const list = JSON.parse(await readFile(path.join(sourceDir, file), 'utf8'));
  for (const e of list) {
    const key = String(e.w || '').trim().toLowerCase();
    if (!key) continue;
    if (!tagSets.has(key)) tagSets.set(key, new Set());
    tagSets.get(key).add(tag);
    if (!temByWord.has(key)) temByWord.set(key, { p: e.p || '', z: e.z || '' });
  }
}

// gk：高考词条，标签里同时带上这个别的考试标签（abandon 这种一词多考）
const gk = [];
for (const [key, tags] of tagSets) {
  if (!tags.has('gk')) continue;
  const r = rowByWord.get(key);
  if (!r) continue;
  gk.push({
    w: key,
    ph: r[col.phonetic] || '',
    tr: (r[col.translation] || '').replace(/\r/g, ''),
    tag: sortTags(tags).join(' '),
    bnc: Number(r[col.bnc]) || 0,
    frq: Number(r[col.frq]) || 0,
    ex: r[col.exchange] || '',
  });
}
gk.sort((a, b) => (a.frq || 1e9) - (b.frq || 1e9) || a.w.localeCompare(b.w));

// 第二份：所有带考试标签的词，存词性、全部标签、频次和释义首行。
// 释义首行是为了让「不在高考词表里的词」也能出清单（选词台上 resilience 这类词要能显示中文）。
const wordPos = Object.create(null);
const allKeys = new Set([...tagSets.keys(), ...temByWord.keys()]);
for (const key of allKeys) {
  const tags = sortTags(tagSets.get(key));
  if (!tags.length) continue;
  const r = rowByWord.get(key);
  const tr = r ? r[col.translation] || '' : '';
  const tem = temByWord.get(key);
  const p = (r ? posFromGloss(tr) : null) || (tem && tem.p) || null;
  const g = firstGloss(tr) || (tem && tem.z ? tem.z.slice(0, 72) : '');
  wordPos[key] = {
    p,
    t: tags.join(' '),
    f: r ? Number(r[col.frq]) || 0 : 0,
    g,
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
const wordsBytes = (await readFile(path.join(outDir, 'words.json'))).length;
console.log('gk 词条', gk.length, '->', (gkBytes / 1024).toFixed(0) + ' KB');
console.log('lemma 组', groups, '词形', Object.keys(lemma).length, '->', (lemmaBytes / 1024 / 1024).toFixed(2) + ' MB');
console.log('带标签词', Object.keys(wordPos).length, '->', (wordsBytes / 1024).toFixed(0) + ' KB');

const counts = Object.fromEntries(EXAM_ORDER.map((t) => [t, 0]));
for (const key of Object.keys(wordPos)) {
  for (const t of wordPos[key].t.split(/\s+/)) counts[t] = (counts[t] || 0) + 1;
}
console.log('各考试词数', Object.entries(counts).map(([t, n]) => t + '=' + n).join(' '));
