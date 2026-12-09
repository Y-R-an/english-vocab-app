// 从 WordNet 3.1 生成「相近词」数据：同族（派生）、近义（同 synset）、反义
// 用法：node scripts/build-rel.mjs /path/to/wordnet/dict
// 只保留高考词表 / 带标签词里的词之间的关联，避免给出一堆没释义的词
import { readFileSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] || '/tmp/wn/package/dict';
const POS = ['noun', 'verb', 'adj', 'adv'];
// WordNet 指针里用单字母词性代码，文件名是全称，必须归一
const POSMAP = { n: 'noun', v: 'verb', a: 'adj', s: 'adj', r: 'adv' };
const key = (pos, off) => (POSMAP[pos] || pos) + ':' + off;
const CAP = { s: 6, r: 3, f: 5, a: 3 };

// 同族词要求词干对得上：resilience -> resilient 而不是 bounce
function stemOverlap(a, b) {
  let i = 0;
  const n = Math.min(a.length, b.length);
  while (i < n && a[i] === b[i]) i++;
  return i;
}
const stemOk = (a, b) => stemOverlap(a, b) >= Math.min(4, Math.max(3, Math.floor(a.length * 0.55)));

function readJson(p) { return JSON.parse(readFileSync(p, 'utf8')); }

// ---- 中文释义重叠：WordNet 同义义项里有大量冷门义（hero -> wedge / torpedo），
// 用「中文释义有共同词」把它筛掉，宁缺勿滥——这是给学生背的材料
function csvRows(path) {
  const text = readFileSync(path, 'utf8');
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function baseZh(word) {
  const chars = String(word || '').replace(/[^\u4e00-\u9fa5]/g, '');
  const set = new Set();
  for (let i = 0; i + 1 < chars.length; i++) set.add(chars.slice(i, i + 2));
  return set;
}

function loadZh(csvPath) {
  if (!csvPath) return null;
  const rows = csvRows(csvPath);
  const head = rows[0];
  const wi = head.indexOf('word');
  const ti = head.indexOf('translation');
  if (wi < 0 || ti < 0) throw new Error('CSV 缺 word/translation 列');
  const zh = new Map();
  for (let i = 1; i < rows.length; i++) {
    const w = String(rows[i][wi] || '').toLowerCase().trim();
    if (!w || !vocab.has(w)) continue;
    const tr = String(rows[i][ti] || '').split(/\\n|\n/)[0] || '';
    const set = baseZh(tr);
    if (set.size) zh.set(w, set);
  }
  return zh;
}

const zhShared = (a, b) => {
  if (!zhOf) return true;
  const x = zhOf.get(a), y = zhOf.get(b);
  if (!x || !y) return true;
  for (const g of x) if (y.has(g)) return true;
  return false;
};


const gk = readJson('src/data/gk.json');
const words = readJson('src/data/words.json');
const frq = new Map();
for (const e of gk) if (e && e.w) frq.set(String(e.w).toLowerCase(), Number(e.frq) || 999999);
for (const [w, v] of Object.entries(words)) if (!frq.has(w)) frq.set(w, Number(v.f) || 999999);
const vocab = new Set(frq.keys());

const zhOf = loadZh(process.argv[3]);
if (zhOf) console.log('中文释义', zhOf.size, '条');

// index.noun: lemma pos synset_cnt p_cnt [ptr_symbol...] sense_cnt tagsense_cnt offset...
const lemmaOffsets = new Map();
for (const pos of POS) {
  const text = readFileSync(join(dir, 'index.' + pos), 'utf8');
  for (const line of text.split('\n')) {
    if (!line || line.startsWith(' ')) continue;
    const t = line.trim().split(/\s+/);
    const lemma = t[0];
    if (!vocab.has(lemma) || lemma.includes('_') || lemma.length < 2) continue;
    const pCnt = Number(t[3]) || 0;
    const offsets = t.slice(4 + pCnt + 2);
    let list = lemmaOffsets.get(lemma);
    if (!list) lemmaOffsets.set(lemma, (list = []));
    for (const off of offsets) if (/^\d+$/.test(off)) list.push({ pos, off });
  }
}

// data.noun: offset lex_filenum ss_type w_cnt (word lex_id)* p_cnt (sym off pos src/tgt)* | gloss
const synsets = new Map();
for (const pos of POS) {
  const text = readFileSync(join(dir, 'data.' + pos), 'utf8');
  for (const line of text.split('\n')) {
    if (!/^\d{8} /.test(line)) continue;
    const parts = line.split(' ');
    const off = parts[0];
    const wCnt = parseInt(parts[3], 16);
    if (!Number.isFinite(wCnt) || wCnt < 1) continue;
    const w = [];
    for (let i = 0; i < wCnt; i++) w.push(parts[4 + i * 2]);
    const pIdx = 4 + wCnt * 2;
    const pCnt = Number(parts[pIdx]) || 0;
    const ptrs = [];
    for (let i = 0; i < pCnt; i++) {
      const b = pIdx + 1 + i * 4;
      if (parts[b + 1] === undefined) break;
      ptrs.push({ sym: parts[b], off: parts[b + 1], pos: parts[b + 2] });
    }
    synsets.set(key(pos, off), { words: w, ptrs });
  }
}

const rel = new Map();
function add(from, kind, to) {
  if (!to || to === from || !vocab.has(to) || to.includes('_')) return;
  let e = rel.get(from);
  if (!e) rel.set(from, (e = { s: new Set(), f: new Set(), a: new Set() }));
  e[kind].add(to);
}

// 一个词只取最常用的两个义项（WordNet index 按义项频度排序），
// 不然 hero 会带出 wedge/submarine/torpedo 这种冷门义项的同义词
const SENSES = 2;
const topSenses = (list) => {
  const byPos = new Map();
  for (const e of list) {
    const arr = byPos.get(e.pos) || [];
    if (arr.length < SENSES) arr.push(e);
    byPos.set(e.pos, arr);
  }
  return [...byPos.values()].flat();
};

for (const [lemma, list] of lemmaOffsets) {
  for (const { pos, off } of topSenses(list)) {
    const syn = synsets.get(key(pos, off));
    if (!syn) continue;
    for (const w2 of syn.words) add(lemma, 's', w2);
    for (const p of syn.ptrs) {
      const kind = p.sym === '+' ? 'f' : p.sym === '!' ? 'a' : null;
      if (!kind) continue;
      const tgt = synsets.get(key(p.pos, p.off));
      if (!tgt) continue;
      for (const w2 of tgt.words) add(lemma, kind, w2);
    }
  }
}

// WordNet 的派生/反义指针只有单向，补成对称，点任意一头都能看到另一头
const sym = new Map();
const edge = (a, b, k) => {
  let e = sym.get(a);
  if (!e) sym.set(a, (e = { s: new Set(), r: new Set(), f: new Set(), a: new Set() }));
  e[k].add(b);
};
for (const [w, e] of rel) {
  for (const b of e.s) {
    // 中文释义重合才算「近义」，两个方向都补；只有 WordNet 义项关系的一律算「相关」，不补反向
    // （不补是因为义项共享：champion 的第 1 义项里有 hero，补反向会把 hero 带出 champion/fighter）
    const hi = zhShared(w, b);
    edge(w, b, hi ? 's' : 'r');
    if (hi) edge(b, w, 's');
  }
  for (const b of e.a) { edge(w, b, 'a'); edge(b, w, 'a'); }
  for (const b of e.f) if (stemOk(w, b) || stemOk(b, w)) { edge(w, b, 'f'); edge(b, w, 'f'); }
}

const out = {};
let n = 0;
for (const [w, e] of sym) {
  const byFrq = (a, b) => (frq.get(a) ?? 999999) - (frq.get(b) ?? 999999) || a.localeCompare(b);
  const s = [...e.s].filter((x) => x !== w).sort(byFrq).slice(0, CAP.s);
  const taken = new Set([w, ...s]);
  const f = [...e.f].filter((x) => !taken.has(x)).sort(byFrq).slice(0, CAP.f);
  for (const x of f) taken.add(x);
  const r = [...e.r].filter((x) => !taken.has(x)).sort(byFrq).slice(0, CAP.r);
  for (const x of r) taken.add(x);
  const a = [...e.a].filter((x) => !taken.has(x)).sort(byFrq).slice(0, CAP.a);
  const o = {};
  if (s.length) o.s = s;
  if (f.length) o.f = f;
  if (r.length) o.r = r;
  if (a.length) o.a = a;
  if (Object.keys(o).length) { out[w] = o; n++; }
}

writeFileSync('src/data/rel.json', JSON.stringify(out));
const size = statSync('src/data/rel.json').size;
const sample = (w) => w + ' -> ' + JSON.stringify(out[w] || null);
console.log('词条', vocab.size, '/ 有相近词的', n, '/ 体积', (size / 1024).toFixed(0) + 'KB');
console.log(sample('resilience'));
console.log(sample('narrate'));
console.log(sample('flawed'));
console.log(sample('happy'));
console.log(sample('prevail'));
console.log(sample('struggle'));
console.log(sample('stress'));
