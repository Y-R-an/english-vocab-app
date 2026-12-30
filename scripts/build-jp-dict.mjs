/**
 * 构建日语词库：JMdict（常用词 + JLPT 词） × 中文释义。
 *
 * 原始数据不随仓库提交，放在 scripts/sources/jp/ 或 JP_SOURCE_DIR 指向的目录：
 *   jmdict-eng-*.json            https://github.com/scriptin/jmdict-simplified/releases
 *   jlpt_words.jsonl.gz          https://github.com/rrrryf/japanese-learning/tree/main/data
 *   gloss_zh.jsonl.gz            同上
 *   gloss_zh_extra.jsonl.gz      同上
 *
 * 产物 src/data/jp-dict.json 是 JMdict 的衍生数据，按 CC-BY-SA 4.0 使用。
 * 运行：node scripts/build-jp-dict.mjs
 */
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';

const root = resolve(import.meta.dirname, '..');
const srcDir = resolve(process.env.JP_SOURCE_DIR || join(root, 'scripts', 'sources', 'jp'));
const outFile = join(root, 'src', 'data', 'jp-dict.json');
const LV_RANK = { N5: 0, N4: 1, N3: 2, N2: 3, N1: 4 };

async function readJsonlGz(path) {
  const buf = await readFile(path);
  return gunzipSync(buf).toString('utf8')
    .split('\n').map((line) => line.trim()).filter(Boolean).map((line) => JSON.parse(line));
}

async function findJmdict() {
  const files = await readdir(srcDir).catch(() => []);
  const candidates = files
    .filter((f) => /^jmdict-eng-.*\.json$/.test(f))
    .sort((a, b) => {
      const common = (f) => (f.includes('-common-') ? 1 : 0);
      return common(a) - common(b) || b.localeCompare(a, 'en', { numeric: true });
    });
  if (!candidates.length) {
    throw new Error('找不到 jmdict-eng-*.json。请从 https://github.com/scriptin/jmdict-simplified/releases 下载，放到 ' + srcDir + '，或用 JP_SOURCE_DIR 指定目录。');
  }
  return join(srcDir, candidates[0]);
}

function cleanGloss(value) {
  return String(value || '').replace(/\s+/g, ' ')
    .replace(/^[;；,，\s]+|[;；,，\s]+$/g, '').trim();
}

function uniqueStrings(values, limit) {
  const out = [];
  const seen = new Set();
  for (const value of values) {
    const s = String(value || '').trim();
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= limit) break;
  }
  return out;
}

const jmdictFile = await findJmdict();
const jmdict = JSON.parse(await readFile(jmdictFile, 'utf8'));
const jlpt = await readJsonlGz(join(srcDir, 'jlpt_words.jsonl.gz'));
const glossBase = await readJsonlGz(join(srcDir, 'gloss_zh.jsonl.gz'));
const glossExtra = await readJsonlGz(join(srcDir, 'gloss_zh_extra.jsonl.gz'));

const levelOf = new Map();
for (const row of jlpt) {
  const form = String(row.word_form || '').trim();
  const level = String(row.level || '').trim();
  if (!form || !(level in LV_RANK)) continue;
  const old = levelOf.get(form);
  if (!old || LV_RANK[level] < LV_RANK[old]) levelOf.set(form, level);
}

const zhOf = new Map();
for (const row of glossBase) {
  const form = String(row.word_form || '').trim();
  const gloss = cleanGloss(row.gloss);
  if (form && gloss) zhOf.set(form, { gloss, accent: String(row.accent || '').trim() });
}
for (const row of glossExtra) {
  const form = String(row.word_form || '').trim();
  const gloss = cleanGloss(row.gloss);
  if (form && gloss) zhOf.set(form, { gloss, accent: String(row.accent || '').trim() });
}

const targets = new Set([...levelOf.keys(), ...zhOf.keys()]);
const entries = [];
const index = Object.create(null);

function isCommon(word, form) {
  return Boolean(
    word.kanji?.some((k) => k.text === form && k.common) ||
    word.kana?.some((k) => k.text === form && k.common)
  );
}

function score(entry) {
  const level = entry.lv ? 5 - LV_RANK[entry.lv] : 0;
  return level * 100 + (entry.g.length ? 20 : 0) + (entry.c ? 10 : 0) + (entry.e.length ? 1 : 0);
}

for (const word of jmdict.words || []) {
  const kanji = uniqueStrings((word.kanji || []).map((k) => k.text), 4);
  const kana = uniqueStrings((word.kana || []).map((k) => k.text), 4);
  const forms = [...kanji, ...kana];
  if (!forms.length) continue;

  const common = forms.some((form) => isCommon(word, form));
  const hasTarget = forms.some((form) => targets.has(form));
  if (!hasTarget && !common) continue;

  let lv = null;
  for (const form of forms) {
    const found = levelOf.get(form);
    if (found && (!lv || LV_RANK[found] < LV_RANK[lv])) lv = found;
  }

  let zh = null;
  let accent = '';
  for (const form of forms) {
    const found = zhOf.get(form);
    if (found) { zh = found.gloss; accent = found.accent; break; }
  }

  const senses = word.sense || [];
  const pos = uniqueStrings(senses.flatMap((s) => s.partOfSpeech || []), 4);
  const en = uniqueStrings(senses.flatMap((s) => (s.gloss || []).map((g) => g.text)), 3);

  const entry = {
    id: String(word.id || ''),
    k: kanji,
    r: kana,
    p: pos,
    g: zh ? [zh] : [],
    e: en,
    lv,
    a: accent,
    c: common,
  };

  const i = entries.length;
  entries.push(entry);
  for (const form of forms) {
    const old = index[form];
    if (old == null) { index[form] = i; continue; }
    const prev = entries[old];
    if (score(entry) > score(prev)) index[form] = i;
  }
}

const order = entries.map((entry, i) => ({ entry, i })).sort((a, b) =>
  score(b.entry) - score(a.entry) || a.entry.id.localeCompare(b.entry.id)
);
const remap = new Map(order.map((row, next) => [row.i, next]));
const sortedEntries = order.map((row) => row.entry);
const sortedIndex = Object.create(null);
for (const [form, old] of Object.entries(index)) sortedIndex[form] = remap.get(old);

const output = {
  v: 1,
  meta: {
    generatedAt: new Date().toISOString(),
    entries: sortedEntries.length,
    forms: Object.keys(sortedIndex).length,
    jlpt: levelOf.size,
    zh: zhOf.size,
    source: 'JMdict 3.6.2 (CC-BY-SA 4.0); Japanese-Chinese thesaurus (Unlicense); gloss_zh + gloss_zh_extra',
  },
  entries: sortedEntries,
  index: sortedIndex,
};

await writeFile(outFile, JSON.stringify(output));
const size = Buffer.byteLength(JSON.stringify(output));
console.log('entries', output.meta.entries, 'forms', output.meta.forms, 'jlpt', output.meta.jlpt, 'zh', output.meta.zh);
console.log('wrote', outFile, (size / 1024 / 1024).toFixed(2) + 'MB');
