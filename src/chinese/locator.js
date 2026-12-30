/**
 * 证据定位：模型给的引文必须在原文里真的存在。
 *
 * 多处出现且没有足够上下文时返回 ambiguous，绝不“挑一个最像的”。
 * 只允许空白差异（换行/全角空格/多空格）做归一化匹配；匹配成功后仍然
 * 返回原文的 start/end，不返回归一化后的字符串。
 */

function isSpace(ch) {
  return /\s/.test(ch);
}

function buildNormalized(source) {
  const chars = [];
  const map = [];
  let prevSpace = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (isSpace(ch)) {
      if (!prevSpace && chars.length) {
        chars.push(' ');
        map.push(i);
      }
      prevSpace = true;
    } else {
      chars.push(ch);
      map.push(i);
      prevSpace = false;
    }
  }
  if (chars[chars.length - 1] === ' ') { chars.pop(); map.pop(); }
  return { text: chars.join(''), map };
}

function normalizedQuote(quote) {
  return String(quote).replace(/\s+/g, ' ').trim();
}

function contextScore(source, pos, quoteLen, before, after) {
  let score = 0;
  const b = normalizedQuote(before || '');
  const a = normalizedQuote(after || '');
  if (b) {
    const left = source.slice(Math.max(0, pos - b.length), pos);
    if (b.endsWith(left) || left.endsWith(b)) {
      let n = 0;
      while (n < left.length && n < b.length && left[left.length - 1 - n] === b[b.length - 1 - n]) n++;
      score += n;
    }
  }
  if (a) {
    const right = source.slice(pos + quoteLen, pos + quoteLen + a.length);
    if (a.startsWith(right) || right.startsWith(a)) {
      let n = 0;
      while (n < right.length && n < a.length && right[n] === a[n]) n++;
      score += n;
    }
  }
  return score;
}

function exactMatches(source, quote) {
  const out = [];
  if (!quote) return out;
  let from = 0;
  while (out.length < 200) {
    const i = source.indexOf(quote, from);
    if (i < 0) break;
    out.push({ start: i, end: i + quote.length, text: quote });
    from = i + Math.max(1, quote.length);
  }
  return out;
}

function normalizedMatches(source, quote) {
  const q = normalizedQuote(quote);
  if (!q) return [];
  const nq = buildNormalized(q);
  const ns = buildNormalized(source);
  if (!nq.text) return [];
  const out = [];
  let from = 0;
  while (out.length < 200) {
    const i = ns.text.indexOf(nq.text, from);
    if (i < 0) break;
    const start = ns.map[i];
    const end = ns.map[i + nq.text.length - 1] + 1;
    out.push({ start, end, text: source.slice(start, end) });
    from = i + Math.max(1, nq.text.length);
  }
  return out;
}

export function locateQuote(source, quote, options = {}) {
  const src = String(source || '');
  const q = String(quote || '').replace(/\r\n?/g, '\n');
  const trimmed = q.trim();
  if (!trimmed) return { status: 'not_found', reason: 'empty_quote' };

  let matches = exactMatches(src, trimmed);
  let match = 'exact';
  if (matches.length === 0) {
    matches = normalizedMatches(src, trimmed);
    match = 'whitespace';
  }
  if (matches.length === 0) return { status: 'not_found', reason: 'quote_missing' };
  if (matches.length === 1) {
    return Object.assign({ status: 'ok', match }, matches[0]);
  }

  const before = options.before || '';
  const after = options.after || '';
  const scored = matches.map((m) => Object.assign({}, m, {
    score: contextScore(src, m.start, m.text.length, before, after),
  }));
  scored.sort((a, b) => b.score - a.score);
  if (scored[0].score > 0 && scored[0].score > (scored[1] ? scored[1].score : -1)) {
    const best = scored[0];
    return { status: 'ok', match, start: best.start, end: best.end, text: best.text, score: best.score };
  }
  return {
    status: 'ambiguous',
    reason: 'multiple_matches',
    matches: scored.map((m) => ({ start: m.start, end: m.end, text: m.text, score: m.score })),
  };
}

/**
 * 校验一组证据。定位失败的条目被丢弃并写 warning，绝不保留错误的 start/end。
 * items 可以是字符串或 { quote, note }。
 */
export function normalizeEvidence(items, options = {}) {
  const source = String(options.source || '');
  const before = options.before || '';
  const after = options.after || '';
  const limit = Math.max(0, Math.min(12, Number(options.limit) || 6));
  const warnings = [];
  const out = [];
  const list = Array.isArray(items) ? items : [];
  for (const raw of list.slice(0, limit)) {
    const quote = String(raw && typeof raw === 'object' ? raw.quote : raw || '').trim().slice(0, 240);
    const note = String(raw && typeof raw === 'object' ? raw.note || '' : '').trim().slice(0, 160);
    if (!quote) continue;
    const hit = locateQuote(source, quote, { before, after });
    if (hit.status !== 'ok') {
      warnings.push(hit.status === 'ambiguous'
        ? '证据「' + quote.slice(0, 28) + '」在原文里出现多次，未采用'
        : '证据「' + quote.slice(0, 28) + '」未在原文中找到，已丢弃');
      continue;
    }
    if (out.some((x) => x.start === hit.start && x.end === hit.end)) continue;
    out.push({
      quote: hit.text,
      note,
      start: hit.start,
      end: hit.end,
      match: hit.match,
    });
  }
  return { items: out, warnings };
}

/** 取一段上下文，给提示词消歧，也用于界面上的“位置”。 */
export function contextAround(source, start, end, span = 80) {
  const a = Math.max(0, Number(start) - span);
  const b = Math.min(source.length, Number(end) + span);
  return {
    before: source.slice(a, Math.max(a, Number(start))),
    after: source.slice(Math.min(source.length, Number(end)), b),
  };
}
