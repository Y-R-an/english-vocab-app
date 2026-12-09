import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tokenizeDocument, extractWords, extractPhrases, POS_LABEL } from '../src/tokenizer.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const text = fs.readFileSync(path.join(here, '../test/fixtures/sample.txt'), 'utf8');
const doc = tokenizeDocument(text);

let badOffset = 0, badCover = 0, missing = [];
for (const t of doc.tokens) {
  if (text.slice(t.start, t.end) !== t.text) { badOffset++; if (missing.length < 5) missing.push(t); }
}
for (const p of doc.paragraphs) {
  for (const s of p.sentences) {
    for (const t of s.tokens) if (t.start < s.start || t.end > s.end) badCover++;
  }
}

console.log('== stats ==');
console.log(doc.stats);
console.log('offset mismatches:', badOffset, 'coverage issues:', badCover);
if (missing.length) console.log(missing);

console.log('\n== 句子切分 ==');
for (const p of doc.paragraphs) {
  console.log('[p' + p.index + '] ' + p.sentences.length + ' 句');
  for (const s of p.sentences) console.log('  - ' + JSON.stringify(s.text));
}

console.log('\n== 词元（前 40）==');
for (const t of doc.tokens.slice(0, 40)) {
  if (t.kind === 'word') {
    console.log('  ' + t.text.padEnd(14) + ' base=' + String(t.base).padEnd(14) + ' pos=' + String(t.pos).padEnd(6)
      + (POS_LABEL[t.pos] || '').padEnd(6) + ' form=' + t.form);
  } else {
    console.log('  ' + t.text.padEnd(14) + ' [' + t.kind + ']');
  }
}

console.log('\n== 词频 Top 15 ==');
for (const w of extractWords(doc).slice(0, 15)) {
  console.log('  ' + w.base.padEnd(16) + (POS_LABEL[w.pos] || w.pos).padEnd(8) + 'x' + String(w.count).padEnd(4) + JSON.stringify(w.surfaces));
}

console.log('\n== 短语候选 Top 12 ==');
for (const ph of extractPhrases(doc).slice(0, 12)) {
  console.log('  ' + ph.phrase.padEnd(28) + 'x' + ph.count + '  [' + ph.pos.join(' ') + ']');
}

console.log('\n== 可疑还原（pos 未定 / 置信度低）==');
for (const w of extractWords(doc)) {
  if (w.pos === '?' || w.pos === 'np') console.log('  ' + w.base + ' <' + w.pos + '> x' + w.count + ' ' + JSON.stringify(w.surfaces));
}
