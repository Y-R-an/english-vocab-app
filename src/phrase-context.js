import { tokenizeDocument } from './tokenizer.js';
import { restoreGap, restoreSelection, recommendPhrase } from './gap-phrase.js';

// 同样的短语可以在同一句里出现两次。上下文中只标记这一次实际保留的词。
export function phraseContext(doc, phrase) {
  const raw = phrase.text.trim().toLowerCase();
  if (!raw || !doc) return '';
  const { tokens } = doc;
  let gis = phrase.gis;
  if (!gis?.length) {
    const found = restoreSelection(doc, raw, phrase.gap) || restoreGap(tokens, raw, phrase.gap);
    gis = found?.gis;
  }
  if (!gis?.length) {
    const start = tokens.find(
      (t) =>
        t.kind !== 'punct' &&
        doc.text.slice(t.start, t.start + raw.length).toLowerCase() === raw &&
        !/[a-zA-Z]/.test(doc.text[t.start + raw.length] || ''),
    );
    if (!start) return '';
    gis = tokens
      .filter((t) => t.start >= start.start && t.end <= start.start + raw.length && t.kind !== 'punct')
      .map((t) => t.gi);
  }
  const first = tokens[gis[0]];
  if (!first) return '';
  const sentence = doc.paragraphs[first.paragraph].sentences[first.sentence];
  const chosen = new Set(gis);
  if (gis.some((i) => tokens[i]?.sentenceStart !== first.sentenceStart)) return '';
  let result = '',
    cursor = sentence.start;
  for (const i of gis) {
    const t = tokens[i];
    result += doc.text.slice(cursor, t.start);
    if (!chosen.has(i - 1)) result += '【';
    result += t.text;
    if (!chosen.has(i + 1)) result += '】';
    cursor = t.end;
  }
  return (result + doc.text.slice(cursor, sentence.end)).replace(/\s+/g, ' ').trim();
}

// 不用搭配表直接决定译文。离线时仅在原句有明确结构线索时采用本地结果。
export function localPhraseSense(ctx) {
  const s = ctx.toLowerCase();
  if (/【as long as】/.test(s)) {
    if (
      /【as long as】 (?:i|you|we|they|she|he|it) (?:do|does|did|can|could|am|is|are|was|were)\b/.test(
        s,
      ) &&
      !/^【as long as】/.test(s)
    )
      return '';
    if (
      /【as long as】 (?:the|a|an|this|that|my|your|his|her|its|our|their) [\w-]+[.!?]?$/.test(s) &&
      /(?:\b(?:is|are|was|were|twice|half)|times) 【as long as】/.test(s)
    )
      return '和…一样长';
    if (/^【as long as】 (?:you|he|she|they|we|i|it) .+?, .+/.test(s)) return '只要';
  }
  if (/【as well as】 (?:i|you|we|they|she|he|it) (?:do|does|did|can|could)\b/.test(s))
    return '和…一样好';
  if (/【as well as】/.test(s) && /\b[A-Z][a-z]+ 【as well as】 [A-Z][a-z]+[.!?]?$/.test(ctx))
    return '以及';
  if (/【as soon as】 (?:you|he|she|they|we|i|it) \w+/.test(s)) return '一…就…';
  if (/【as】 (?:tall|long|short|fast|wide|high|deep|heavy|old|large|big|quick|small) 【as】/.test(s)) {
    return (
      '和…一样' +
      {
        tall: '高',
        long: '长',
        short: '短',
        fast: '快',
        wide: '宽',
        high: '高',
        deep: '深',
        heavy: '重',
        old: '大',
        large: '大',
        big: '大',
        quick: '快',
        small: '小',
      }[s.match(/【as】 (\w+) 【as】/)[1]]
    );
  }
  if (/【too】 .+ 【for】 .+ 【to】 [a-z]/.test(s)) return '对…来说太…而不能…';
  if (/【from】 .+ 【via】 .+ 【to】 [a-z]/.test(s)) return '从…经由…到…';
  if (/【(?:take|took|takes|taken|taking)】 .+ 【into (?:account|consideration)】/.test(s))
    return '把…考虑在内';
  return '';
}

export function preparePhrase(doc, p, saved = p) {
  const ctx = phraseContext(doc, p);
  const legacy = saved.zh && !saved.contextSource && !saved.ai;
  const preset = legacy && recommendPhrase(p.text.split(/\s+/).map((text) => ({ text })))?.zh;
  const manual =
    saved.contextSource === 'manual' || (legacy && !p.text.includes('…') && saved.zh !== preset);
  const valid =
    saved.zh && (manual || (ctx && saved.ctx === ctx && ['ai', 'local'].includes(saved.contextSource)));
  p.ctx = ctx;
  p.zh = valid ? saved.zh : '';
  p.contextSource = valid ? (manual ? 'manual' : saved.contextSource) : '';
  p.ai = p.contextSource === 'ai';
  return p;
}

export function preparePhrases(sheet) {
  if (!sheet?.phrases?.length) return;
  const doc = tokenizeDocument(sheet.source || '');
  for (const p of sheet.phrases) preparePhrase(doc, p);
}

export function phraseSnapshot(p) {
  return {
    text: p.text.trim(),
    gap: p.gap,
    ctx: p.ctx,
    zh: p.zh?.trim() || '',
    contextSource: p.contextSource,
    ai: p.contextSource === 'ai',
  };
}

const inFlight = new WeakMap();
export const phrasePending = (p) => inFlight.has(p);

// 同一批响应按 w 回传，所以同形但语境不同的短语必须分批。
export async function resolvePhrases(phrases, ask, retry = false) {
  const jobs = new Set(),
    batches = [];
  for (const p of phrases) {
    if (!p.ctx || !p.text.trim() || (p.contextSource === 'manual' && !retry)) continue;
    if (inFlight.has(p)) {
      jobs.add(inFlight.get(p));
      continue;
    }
    if (!retry && (p.contextSource === 'ai' || p.checked)) continue;
    if (!ask) {
      if (!p.zh) {
        p.zh = localPhraseSense(p.ctx);
        if (p.zh) p.contextSource = 'local';
      }
      continue;
    }
    const w = p.text.trim().toLowerCase();
    let batch = batches.find((b) => b.length < 12 && !b.some((x) => x.w === w));
    if (!batch) {
      batch = [];
      batches.push(batch);
    }
    batch.push({ p, w, ctx: p.ctx });
  }
  for (const batch of batches) {
    const job = Promise.resolve()
      .then(async () => {
        let answers = [];
        try {
          const res = await ask({
            task: 'gloss',
            items: batch.map(({ w, ctx }) => ({ w, ctx, phrase: true })),
            retry: retry ? 'bad' : undefined,
          });
          answers = res.items || [];
        } catch {
          /* 失败后仅尝试原句规则，允许用户重试或手填。 */
        }
        for (const { p, w, ctx } of batch) {
          if (
            p.ctx !== ctx ||
            p.text.trim().toLowerCase() !== w ||
            (p.contextSource === 'manual' && !retry)
          )
            continue;
          const zh = answers
            .find((a) => a.w?.toLowerCase() === w)
            ?.zh?.split(/[；;]/)[0]
            .trim();
          p.checked = true;
          if (zh) {
            p.zh = zh;
            p.ai = true;
            p.contextSource = 'ai';
          } else if (!p.zh) {
            p.zh = localPhraseSense(ctx);
            if (p.zh) p.contextSource = 'local';
          }
        }
      })
      .finally(() => {
        for (const { p } of batch) inFlight.delete(p);
      });
    for (const { p } of batch) inFlight.set(p, job);
    jobs.add(job);
  }
  await Promise.all(jobs);
}
