#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { tokenizeDocument, extractWords, extractPhrases, POS_LABEL } from './src/tokenizer.js';
import { createDict } from './src/dict.js';

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const files = args.filter((a) => !a.startsWith('--'));

const TOP = Number(process.env.TOP || 40);

// 词库是可选的：没生成 src/data/*.json 也能跑，只是没有释义和词典词形还原。
async function loadDict() {
  try {
    const read = async (f) => JSON.parse(await readFile(new URL('./src/data/' + f, import.meta.url), 'utf8'));
    const [gk, lemma, words] = await Promise.all([read('gk.json'), read('lemma.json'), read('words.json')]);
    return createDict({ gk, lemma, words });
  } catch {
    return null;
  }
}

function readStdin() {
  return new Promise((resolve, reject) => {
    let buf = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => { buf += c; });
    process.stdin.on('end', () => resolve(buf));
    process.stdin.on('error', reject);
  });
}

function pad(s, n) {
  const w = [...String(s)].reduce((a, ch) => a + (ch.charCodeAt(0) > 255 ? 2 : 1), 0);
  return String(s) + ' '.repeat(Math.max(0, n - w));
}

function padLeft(s, n) {
  const w = [...String(s)].reduce((a, ch) => a + (ch.charCodeAt(0) > 255 ? 2 : 1), 0);
  return ' '.repeat(Math.max(0, n - w)) + String(s);
}

const text = files.length
  ? await readFile(files[0], 'utf8')
  : await readStdin();

if (!text.trim()) {
  console.error('用法：node cli.mjs <文件> | cat a.txt | node cli.mjs');
  process.exit(2);
}

const dict = await loadDict();
const t0 = performance.now();
const doc = tokenizeDocument(text, { dict });
const ms = performance.now() - t0;
const words = extractWords(doc, { minCount: 1, contentOnly: true });
const phrases = extractPhrases(doc, { min: 2, max: 4, minCount: 2 });
const st = doc.stats;

console.log('字符 ' + st.chars + ' · 段落 ' + st.paragraphs + ' · 句子 ' + st.sentences +
  ' · token ' + st.tokens + ' · 词 ' + st.words + ' · 不同词形 ' + st.uniqueBases);
if (dict) console.log('词库 ' + dict.wordCount + ' 高考词条 · ' + dict.taggedCount + ' 带标签词 · ' + dict.lemmaCount + ' 形变条目');
console.log('未定词性 ' + st.unknownTokens + ' (' + (st.unknownRatio * 100).toFixed(1) + '%) · 分词耗时 ' + ms.toFixed(1) + ' ms');
console.log('');

console.log('词表（按次数，前 ' + TOP + ' 条）：');
console.log(pad('词形', 16) + pad('词性', 10) + padLeft('次数', 5) + '  ' + pad('标签', 8) + '释义');
for (const w of words.slice(0, TOP)) {
  const tag = dict ? dict.tagShort(w.base) : '';
  const gloss = dict ? dict.gloss(w.base, 30, w.pos) : '';
  console.log(pad(w.base, 16) + pad(POS_LABEL[w.pos] || w.pos, 10) + padLeft(w.count, 5) + '   ' + pad(tag, 9) + (gloss || ''));
}

if (phrases.length) {
  console.log('');
  console.log('短语候选（≥2 次，前 30 条）：');
  for (const p of phrases.slice(0, 30)) {
    console.log(padLeft(p.count, 4) + '  ' + p.phrase + '  [' + p.pos.map((x) => POS_LABEL[x] || x).join('+') + ']');
  }
}

if (flags.has('--unknown')) {
  const unknown = new Map();
  for (const t of doc.tokens) {
    if (t.kind === 'word' && t.pos === '?') {
      const rec = unknown.get(t.base) || { n: 0, sample: t.text };
      rec.n++;
      unknown.set(t.base, rec);
    }
  }
  console.log('');
  console.log('未定词性（' + unknown.size + ' 个）：');
  for (const [base, rec] of [...unknown.entries()].sort((a, b) => b[1].n - a[1].n)) {
    console.log(padLeft(rec.n, 4) + '  ' + base + '  (例: ' + rec.sample + ')');
  }
}

if (flags.has('--sentences')) {
  console.log('');
  console.log('句子切分：');
  for (const p of doc.paragraphs) {
    for (const s of p.sentences) {
      console.log('  P' + (p.index + 1) + 'S' + (s.index + 1) + '  ' + s.text.trim());
    }
  }
}

if (flags.has('--json')) {
  console.log('');
  console.log(JSON.stringify({ stats: st, words, phrases }, null, 2));
}