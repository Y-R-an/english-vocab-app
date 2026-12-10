#!/usr/bin/env node
/**
 * 从 rainewhk/gaokao 的英语真题里生成「高考真题词频表」。
 *
 * 用法：
 *   node scripts/build-exam-freq.mjs /tmp/gaokao-corpus
 *   node scripts/build-exam-freq.mjs /tmp/gaokao-corpus src/data/exam-freq.json
 *
 * 口径（刻意收窄，先保证可解释）：
 *   - 只统计「阅读理解」和「完形填空」的正文；
 *   - 不统计题干、选项、语法填空、短文改错、听力、写作；
 *   - 按词形还原后的 base 聚合，按年份记录次数；
 *   - 同一篇正文在多套卷里重复出现时只算一次（用正文哈希去重）。
 *
 * 数据来源：https://github.com/rainewhk/gaokao
 * 上游 README 写「仅供研究和学术用途，不应用于商业目的」。
 * 本脚本只产出统计结果（词频），不复制、不分发真题原文。
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { tokenizeDocument } from '../src/tokenizer.js';

const SECTIONS = new Set(['阅读理解', '完形填空']);
const CJK_RE = /[\u3400-\u9fff]/;
const WORD_RE = /[a-z]/;

// 这些词在词典里会被并到另一个更“基础”的词，但在高考词表里它们是独立条目，
// 或者并过去会误导词频（people 并到 person、more/most 并到 many）。
// 词频表按“学生看到的词”统计，所以这里强制保留原形。
const KEEP_AS_IS = new Set([
  'people', 'more', 'most', 'better', 'best', 'worse', 'worst',
  'less', 'least', 'further', 'farther', 'elder', 'eldest',
  'data', 'media', 'means', 'clothes',
]);

function isDir(p) {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

function sha1(s) {
  return crypto.createHash('sha1').update(s).digest('hex');
}

function looksLikeInstruction(line) {
  const s = String(line || '').trim();
  if (!s) return true;
  if (CJK_RE.test(s) && (s.match(/[A-Za-z]/g) || []).length < 4) return true;
  if (/^\s*\d{1,2}\s*[.．、]\s*[（(]?\d+(?:\.\d+)?\s*分/.test(s)) return true;
  if (/^\s*[（(]?\d+[）)]?\s*[.．、]?\s*$/.test(s)) return true;
  if (/^(阅读|完形|语法|请|根据|注意|第[一二三四五六七八九十]+部分|第一节|第二节)/.test(s)) return true;
  return false;
}

function trimLeadingInstructions(text) {
  const lines = String(text || '').split('\n');
  let i = 0;
  while (i < lines.length && looksLikeInstruction(lines[i])) i++;
  return lines.slice(i).join('\n');
}

function findReadingCut(text) {
  const re = /\n\s*(?:[（(]\s*(\d{1,2})\s*[）)]|(\d{1,2})\s*[.．]?)\s*(?=[A-Z"“])/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const idx = m.index;
    if (idx < 120) continue;
    const tail = text.slice(idx, idx + 900);
    if (/\n\s*A[.．]\s+/.test(tail)
      || /_{3,}/.test(tail)
      || /\b(?:What|Which|Why|How|Who|Where|When)\b/.test(tail)) {
      return idx;
    }
  }
  return -1;
}

function findClozeCut(text) {
  const re = /\n\s*A[.．]\s*/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m.index >= 300) return m.index;
  }
  return -1;
}

function cleanProse(text) {
  return String(text || '')
    .replace(/[（(][^()（）]*[\u3400-\u9fff][^()（）]*[）)]/g, ' ')
    .replace(/[\u3400-\u9fff]+/g, ' ')
    .replace(/[\u3164\u3000]/g, ' ')
    .replace(/[﹣–—]/g, '-')
    .replace(/[，]/g, ', ')
    .replace(/[？]/g, '? ')
    .replace(/[：]/g, ': ')
    .replace(/[；]/g, '; ')
    .replace(/[！]/g, '! ')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[（(]\s*\d{1,2}\s*[）)]/g, ' ')
    .replace(/\b\d{1,2}\s*\(\s*[a-z]{2,}\s*\)/g, ' ')
    .replace(/_{2,}/g, ' ')
    .replace(/[|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractPassage(raw, type) {
  let t = String(raw || '').replace(/\r\n?/g, '\n');
  t = t.replace(/[\u3164\u3000]/g, ' ');
  if (type === '阅读理解') {
    const cut = findReadingCut(t);
    if (cut > 0) t = t.slice(0, cut);
  } else {
    const cut = findClozeCut(t);
    if (cut > 0) t = t.slice(0, cut);
  }
  t = trimLeadingInstructions(t);
  return cleanProse(t);
}

function collectFiles(root) {
  const dataset = isDir(path.join(root, 'dataset', '英语'))
    ? path.join(root, 'dataset', '英语')
    : root;
  const out = [];
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir).sort()) {
      const p = path.join(dir, name);
      if (isDir(p)) walk(p);
      else if (name.endsWith('.jsonl')) out.push(p);
    }
  };
  walk(dataset);
  return { dataset, files: out };
}

function main() {
  const root = path.resolve(process.argv[2] || '');
  if (!root || !isDir(root)) {
    console.error('用法: node scripts/build-exam-freq.mjs <corpus-root> [outfile]');
    process.exit(2);
  }
  const outfile = path.resolve(process.argv[3] || 'src/data/exam-freq.json');
  const { dataset, files } = collectFiles(root);

  const wordMap = new Map();
  const seenPassages = new Set();
  const yearPassages = new Map();
  const yearTokens = new Map();
  const yearRecords = new Map();
  let records = 0;
  let passages = 0;
  let duplicates = 0;
  let skipped = 0;
  let tokenCount = 0;
  const started = Date.now();

  for (const file of files) {
    const type = path.basename(file, '.jsonl');
    if (!SECTIONS.has(type)) continue;
    const rel = path.relative(dataset, file);
    const yearFromPath = Number(rel.split(path.sep)[0]);
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    for (const line of lines) {
      if (!line.trim()) continue;
      let obj;
      try { obj = JSON.parse(line); } catch { skipped++; continue; }
      records++;
      yearRecords.set(yearFromPath, (yearRecords.get(yearFromPath) || 0) + 1);
      const text = extractPassage(obj.question, type);
      if (text.length < 80) { skipped++; continue; }
      const hash = sha1(text.toLowerCase());
      if (seenPassages.has(hash)) { duplicates++; continue; }
      seenPassages.add(hash);
      passages++;
      yearPassages.set(yearFromPath, (yearPassages.get(yearFromPath) || 0) + 1);

      const doc = tokenizeDocument(text);
      let keptTokens = 0;
      for (const t of doc.tokens) {
        if (t.kind !== 'word') continue;
        const lower = t.lower;
        let base = t.base || lower;
        if (!base || base.length < 2 || !WORD_RE.test(base) || t.pos === 'abbrev') continue;
        if (KEEP_AS_IS.has(lower)) base = lower;
        else if (t.confident === false) base = lower;
        if (!base || base.length < 2) continue;
        const surface = String(t.text || '').toLowerCase();
        let e = wordMap.get(base);
        if (!e) {
          e = { count: 0, passages: 0, years: {}, forms: {}, first: yearFromPath, last: yearFromPath, passageSet: new Set() };
          wordMap.set(base, e);
        }
        e.count++;
        tokenCount++;
        keptTokens++;
        e.years[yearFromPath] = (e.years[yearFromPath] || 0) + 1;
        e.forms[surface] = (e.forms[surface] || 0) + 1;
        if (!e.passageSet.has(hash)) {
          e.passageSet.add(hash);
          e.passages++;
        }
        if (yearFromPath < e.first) e.first = yearFromPath;
        if (yearFromPath > e.last) e.last = yearFromPath;
      }
      // yearTokens 与 tokens 同一口径：只算被收进词表的词 token，所以各年相加等于 tokens
      yearTokens.set(yearFromPath, (yearTokens.get(yearFromPath) || 0) + keptTokens);
    }
  }

  const words = {};
  for (const [base, e] of [...wordMap.entries()].sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]))) {
    words[base] = {
      count: e.count,
      passages: e.passages,
      years: e.years,
      first: e.first,
      last: e.last,
      forms: Object.fromEntries([...Object.entries(e.forms)].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 4)),
    };
  }

  const meta = {
    v: 1,
    generatedAt: new Date().toISOString(),
    source: {
      name: 'rainewhk/gaokao',
      url: 'https://github.com/rainewhk/gaokao',
      license: 'Apache-2.0；上游 README 另有限制：仅供研究和学术用途，不应用于商业目的',
      dataset: 'dataset/英语',
    },
    sections: [...SECTIONS],
    lemmaPolicy: {
      keepAsIs: [...KEEP_AS_IS].sort(),
      note: '其余按词形还原后的 base 聚合；屈折变化合并，派生不合并。',
    },
    tokenPolicy: 'tokens 与 yearTokens 都只算被收进词表的词 token；不含标点、数字、缩写与长度小于 2 的 token。',
    years: { from: Math.min(...yearPassages.keys()), to: Math.max(...yearPassages.keys()) },
    files: files.filter((f) => SECTIONS.has(path.basename(f, '.jsonl'))).length,
    records,
    passages,
    duplicates,
    skipped,
    tokens: tokenCount,
    unique: wordMap.size,
    yearPassages: Object.fromEntries([...yearPassages.entries()].sort((a, b) => a[0] - b[0])),
    yearRecords: Object.fromEntries([...yearRecords.entries()].sort((a, b) => a[0] - b[0])),
    yearTokens: Object.fromEntries([...yearTokens.entries()].sort((a, b) => a[0] - b[0])),
    elapsedMs: Date.now() - started,
  };

  fs.mkdirSync(path.dirname(outfile), { recursive: true });
  fs.writeFileSync(outfile, JSON.stringify({ meta, words }));
  console.log(JSON.stringify(meta, null, 2));
  console.log('written', outfile, (fs.statSync(outfile).size / 1024 / 1024).toFixed(2) + 'MB');
  console.log('top', Object.entries(words).slice(0, 20).map(([w, e]) => w + ':' + e.count).join(' '));
}

export { extractPassage, cleanProse };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
