import { tokenizeDocument, extractWords, extractPhrases, POS_LABEL } from '/src/tokenizer.js';
import { createDict } from '/src/dict.js';

const $ = (id) => document.getElementById(id);
const textarea = $('text');
let state = null;

// ---- 词库加载（ECDICT 生成的三份 JSON，共约 5MB，首次打开时并行取） ----
let dict = null;
let dictPromise = null;

function loadDict() {
  if (dictPromise) return dictPromise;
  dictPromise = (async () => {
    try {
      const get = async (f) => {
        const res = await fetch('/src/data/' + f);
        if (!res.ok) throw new Error(f + ' ' + res.status);
        return res.json();
      };
      const [gk, lemma, words, zipf] = await Promise.all([get('gk.json'), get('lemma.json'), get('words.json'), get('zipf.json').catch(() => ({}))]);
      dict = createDict({ gk, lemma, words, zipf });
      return dict;
    } catch (err) {
      console.warn('词库未加载，退化为纯规则模式：', err);
      return null;
    }
  })();
  return dictPromise;
}

const SAMPLE = [
  'Researchers at the U.S. National Academy of Sciences found that global temperatures had risen by 1.1 degrees Celsius compared with pre-industrial levels. Mr. Smith, who has studied the issue for nearly forty years, argues that the pace of change is faster than most models predicted.',
  '\u201cI am not sure we have enough time,\u201d she said. \u201cThe window is closing, and the decisions made in the next decade will determine whether we avoid the worst outcomes.\u201d',
  'Scientists have identified several well-known feedback loops: melting ice reduces reflection, warming oceans release dissolved gases, and thawing permafrost may release methane that had been trapped for thousands of years.',
].join('\n\n');

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

const posZh = (pos) => POS_LABEL[pos] || pos;
const tokClass = (pos) => (POS_LABEL[pos] ? 'tok pos-' + pos : 'tok pos-unk');

function tagBadge(base) {
  const short = dict ? dict.tagShort(base) : '';
  if (!short) return '';
  return '<span class="tag">' + esc(short) + '</span>';
}

function sentenceText(w) {
  const para = state.doc.paragraphs[w.paragraph];
  const sent = para && para.sentences[w.sentence];
  const text = sent ? sent.text.trim() : '';
  return text.length > 48 ? text.slice(0, 48) + '\u2026' : text;
}

function renderWords() {
  const words = state.words.slice();
  const mode = $('sort').value;
  if (mode === 'alpha') {
    words.sort((a, b) => a.base.localeCompare(b.base));
  } else if (mode === 'pos') {
    words.sort((a, b) => a.pos.localeCompare(b.pos) || a.base.localeCompare(b.base));
  } else if (mode === 'level') {
    words.sort((a, b) => {
      const ra = dict ? dict.freqOf(a.base) || 999999 : 999999;
      const rb = dict ? dict.freqOf(b.base) || 999999 : 999999;
      return ra - rb || a.base.localeCompare(b.base);
    });
  }
  const head = '<table><thead><tr><th>词形</th><th>词性</th><th>考纲</th><th>次数</th><th>释义（ECDICT）</th><th>出现形式</th></tr></thead><tbody>';
  const rows = words.map((w) => {
    const forms = Object.keys(w.surfaces).join(' \u00b7 ');
    const gloss = dict ? dict.gloss(w.base, 40, w.pos) : '';
    return '<tr title="' + esc(sentenceText(w)) + '">' +
      '<td class="base">' + esc(w.base) + '</td>' +
      '<td>' + esc(posZh(w.pos)) + '</td>' +
      '<td>' + tagBadge(w.base) + '</td>' +
      '<td class="num">' + w.count + '</td>' +
      '<td class="gloss">' + esc(gloss) + '</td>' +
      '<td class="ctx">' + esc(forms) + '</td></tr>';
  }).join('');
  $('words').innerHTML = head + rows + '</tbody></table>';
  $('wcount').textContent = words.length + ' 条';
}

function renderPhrases() {
  const list = state.phrases;
  if (!list.length) {
    $('phrases').innerHTML = '<p class="hint">这段文本里没有重复出现（\u22652 次）的短语候选。</p>';
    $('pcount').textContent = '0 条';
    return;
  }
  const items = list.map((p) => {
    return '<span class="item"><b>' + esc(p.phrase) + '</b>' +
      '<span class="cnt">\u00d7' + p.count + '</span> ' +
      '<span class="cnt">' + esc(p.pos.map(posZh).join('+')) + '</span></span>';
  }).join('');
  $('phrases').innerHTML = '<div class="phrase">' + items + '</div>';
  $('pcount').textContent = list.length + ' 条';
}

function renderSentences() {
  const html = state.doc.paragraphs.map((p, pi) => {
    const sentences = p.sentences.map((s) => {
      const toks = s.tokens.map((t) => {
        if (t.kind !== 'word') {
          if (t.kind === 'num') return '<span class="tok">' + esc(t.text) + '</span>';
          return esc(t.text);
        }
        const gloss = dict ? dict.gloss(t.base, 30, t.pos) : '';
        const title = '原形 ' + t.base + ' \u00b7 ' + posZh(t.pos) + (gloss ? ' \u00b7 ' + gloss : '') + (t.rule ? ' \u00b7 ' + t.rule : '');
        return '<span class="' + tokClass(t.pos) + '" title="' + esc(title) + '">' + esc(t.text) + '</span>';
      }).join('');
      return '<p class="sent">' + toks + '</p>';
    }).join('');
    return '<div class="para"><div class="legend">\u7b2c ' + (pi + 1) + ' \u6bb5 \u00b7 ' + p.sentences.length + ' \u53e5</div>' + sentences + '</div>';
  }).join('');
  $('sentences').innerHTML = html;
}

function renderLegend() {
  const order = ['v', 'n', 'adj', 'adv', 'prep', 'conj', 'pron', 'det', 'aux', 'modal', 'np'];
  const items = order.map((pos) => '<span class="' + tokClass(pos) + '"><b>' + esc(posZh(pos)) + '</b></span>').join('');
  $('legend').innerHTML = items + '<span class="tok pos-unk"><b>\u672a\u5b9a</b></span>';
}

async function analyze() {
  const text = textarea.value;
  if (!text.trim()) {
    $('stats').textContent = '\u8fd8\u6ca1\u6709\u6587\u672c\u3002';
    return;
  }
  $('run').disabled = true;
  const d = await loadDict();
  $('run').disabled = false;
  const t0 = performance.now();
  try {
    const doc = tokenizeDocument(text, { dict: d });
    const words = extractWords(doc, { minCount: 1, contentOnly: true });
    const phrases = extractPhrases(doc, { min: 2, max: 4, minCount: 2 });
    const ms = performance.now() - t0;
    state = { doc, words, phrases };
    const st = doc.stats;
    const parts = [
      '\u5b57\u7b26 ' + st.chars,
      '\u6bb5\u843d ' + st.paragraphs,
      '\u53e5\u5b50 ' + st.sentences,
      'token ' + st.tokens,
      '\u8bcd ' + st.words,
      '\u4e0d\u540c\u8bcd\u5f62 ' + st.uniqueBases,
      '\u672a\u5b9a\u8bcd\u6027 ' + st.unknownTokens + ' (' + (st.unknownRatio * 100).toFixed(1) + '%)',
      '\u8017\u65f6 ' + ms.toFixed(1) + ' ms',
    ];
    if (d) parts.push('\u8bcd\u5e93 ' + d.wordCount + ' \u9ad8\u8003\u8bcd\u6761 / ' + d.lemmaCount + ' \u5f62\u53d8\u6761\u76ee');
    else parts.push('\u8bcd\u5e93\u672a\u52a0\u8f7d\uff08node scripts/build-dict.mjs\uff09');
    $('stats').textContent = parts.join('  \u00b7  ');
    renderWords();
    renderPhrases();
    renderSentences();
  } catch (err) {
    state = null;
    $('stats').innerHTML = '<span class="msg err">\u5206\u6790\u5931\u8d25\uff1a' + esc(err && err.message ? err.message : String(err)) + '</span>';
  }
}

$('run').addEventListener('click', analyze);
$('sample').addEventListener('click', () => { textarea.value = SAMPLE; analyze(); });
$('clear').addEventListener('click', () => {
  textarea.value = '';
  state = null;
  $('stats').textContent = '\u7b49\u5f85\u8f93\u5165\u3002';
  $('words').innerHTML = '<p class="hint">\u5206\u6790\u540e\u663e\u793a\u6309 base \u5f52\u5e76\u7684\u8bcd\u8868\u3002</p>';
  $('phrases').innerHTML = '<p class="hint">\u5206\u6790\u540e\u663e\u793a\u77ed\u8bed\u5019\u9009\u3002</p>';
  $('sentences').innerHTML = '<p class="hint">\u5206\u6790\u540e\u663e\u793a\u9010\u53e5\u6807\u6ce8\u3002</p>';
  $('wcount').textContent = '';
  $('pcount').textContent = '';
});
$('sort').addEventListener('change', () => { if (state) renderWords(); });
textarea.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
    e.preventDefault();
    analyze();
  }
});

renderLegend();
loadDict();

// ?demo=1 直接跑示例文本，方便截图与自检
if (new URLSearchParams(location.search).has('demo')) {
  textarea.value = SAMPLE;
  analyze();
}