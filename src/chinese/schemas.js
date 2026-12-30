/**
 * 语文分析的统一信封。模型输出先过这里，界面只消费规范化后的字段。
 * 不接受 HTML、class、style、像素；渲染层只拿纯文本。
 */
import { normalizeEvidence } from './locator.js';

export const ANALYSIS_KINDS = Object.freeze(['character', 'lexical', 'sentence', 'classical', 'appreciation']);
export const SCHEMA_VERSION = 2;

export class AnalysisError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'AnalysisError';
    this.code = code;
  }
}

function clip(value, max) {
  const s = String(value == null ? '' : value)
    .replace(/\u0000/g, '')
    .replace(/\r\n?/g, '\n')
    .trim();
  if (!s) return '';
  const chars = Array.from(s);
  if (chars.length <= max) return s;
  return chars.slice(0, Math.max(1, max - 1)).join('') + '…';
}

function oneLine(value, max) {
  return clip(String(value == null ? '' : value).replace(/\s+/g, ' '), max);
}

function asObject(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (raw.analysis && typeof raw.analysis === 'object' && !Array.isArray(raw.analysis)) return raw.analysis;
  if (raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data)) return raw.data;
  return raw;
}

function normalizeTags(raw) {
  const src = Array.isArray(raw) ? raw : raw ? String(raw).split(/[、,，;；]/) : [];
  const out = [];
  const seen = new Set();
  for (const x of src) {
    const s = oneLine(x, 14);
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= 8) break;
  }
  return out;
}

function normalizeNotes(raw) {
  const out = [];
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? Object.entries(raw).map(([label, text]) => ({ label, text })) : [];
  for (const item of list) {
    let label = '';
    let text = '';
    if (typeof item === 'string') {
      text = item;
    } else if (Array.isArray(item)) {
      label = item[0];
      text = item[1];
    } else if (item && typeof item === 'object') {
      label = item.label || item.name || item.key || '';
      text = item.text || item.value || item.content || '';
    }
    label = oneLine(label, 18);
    text = clip(text, 260);
    if (!text) continue;
    out.push({ label: label || '说明', text });
    if (out.length >= 8) break;
  }
  return out;
}

function normalizeSections(raw) {
  const out = [];
  let list = Array.isArray(raw) ? raw : [];
  if (!list.length && raw && typeof raw === 'object') {
    list = Object.entries(raw).map(([heading, text]) => ({ heading, text }));
  }
  for (const item of list) {
    let heading = '';
    let text = '';
    if (typeof item === 'string') {
      text = item;
    } else if (item && typeof item === 'object') {
      heading = item.heading || item.title || item.name || '';
      text = item.text || item.body || item.content || '';
      if (Array.isArray(text)) text = text.map((x) => String(x)).join('\n');
    }
    heading = oneLine(heading, 16);
    text = clip(text, 1200);
    if (!text) continue;
    out.push({ heading: heading || '说明', text });
    if (out.length >= 8) break;
  }
  return out;
}

function normalizeExamples(raw) {
  const out = [];
  const list = Array.isArray(raw) ? raw : [];
  for (const item of list) {
    let text = '';
    let note = '';
    if (typeof item === 'string') {
      text = item;
    } else if (item && typeof item === 'object') {
      text = item.text || item.quote || item.example || '';
      note = item.note || item.why || item.explain || '';
    }
    text = clip(text, 260);
    note = clip(note, 180);
    if (!text) continue;
    out.push({ text, note });
    if (out.length >= 5) break;
  }
  return out;
}

/**
 * @param {unknown} raw 模型返回的 JSON
 * @param {{kind:string, source:string, quote?:string, before?:string, after?:string, selection?:{start:number,end:number}}} options
 */
export function normalizeAnalysis(raw, options = {}) {
  const src = asObject(raw);
  if (!src) throw new AnalysisError('invalid_output', '模型没有返回 JSON 对象');
  const kind = ANALYSIS_KINDS.includes(options.kind) ? options.kind : 'lexical';

  const quote = clip(options.quote || '', 240);
  const title = oneLine(src.title || src.name || '', 36) || oneLine(quote, 24) || '未命名分析';
  const reading = oneLine(src.reading || src.pinyin || '', 60);
  const gloss = clip(src.gloss || src.summary || src.explain || '', 200);
  const tags = normalizeTags(src.tags);
  const notes = normalizeNotes(src.notes);
  const sections = normalizeSections(src.sections);
  const examples = normalizeExamples(src.examples);

  const meaningful = reading || gloss || tags.length || notes.length || sections.length || examples.length;
  if (!meaningful) throw new AnalysisError('invalid_output', '模型返回的内容为空');

  const evidenceResult = normalizeEvidence(src.evidence, {
    source: options.source || '',
    before: options.before || '',
    after: options.after || '',
    limit: 6,
  });
  const evidence = evidenceResult.items;
  if (!evidence.length && options.selection && quote && options.source) {
    const start = Math.max(0, Math.min(options.source.length, options.selection.start));
    const end = Math.max(start, Math.min(options.source.length, options.selection.end));
    if (options.source.slice(start, end) === quote) {
      evidence.push({ quote, note: '', start, end, match: 'exact' });
    }
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    kind,
    title,
    reading,
    gloss,
    tags,
    notes,
    sections,
    examples,
    evidence,
    warnings: evidenceResult.warnings,
  };
}

/** 给 renderModel 用：只输出允许的字段，避免把模型多余字段带到界面。 */
export function toPublicAnalysis(analysis) {
  return {
    schemaVersion: SCHEMA_VERSION,
    kind: analysis.kind,
    title: analysis.title,
    reading: analysis.reading,
    gloss: analysis.gloss,
    tags: analysis.tags.slice(),
    notes: analysis.notes.map((x) => ({ label: x.label, text: x.text })),
    sections: analysis.sections.map((x) => ({ heading: x.heading, text: x.text })),
    examples: analysis.examples.map((x) => ({ text: x.text, note: x.note })),
    evidence: analysis.evidence.map((x) => ({ quote: x.quote, note: x.note, start: x.start, end: x.end })),
    warnings: analysis.warnings.slice(),
  };
}
