/**
 * 语文引擎。只产出结构化 Analysis，不碰 DOM、不存数据、不自己请求网络。
 * 模型调用统一走 ctx.provider.chat(messages, options)，由宿主决定 BYOK 还是云端。
 */
import { parseJsonLoose } from '../ai.js';
import { classifySelection, normalizeText, trimRange } from './text.js';
import { contextAround, locateQuote } from './locator.js';
import { AnalysisError, ANALYSIS_KINDS, normalizeAnalysis, toPublicAnalysis } from './schemas.js';
import { PROMPT_VERSION, TASK_META, maxTokensFor, messagesFor } from './prompts.js';

export const ENGINE_VERSION = '0.1.0';
export const PROMPT_VERSIONS = Object.freeze({ default: PROMPT_VERSION });

export class EngineError extends Error {
  constructor(code, message, cause) {
    super(message || code);
    this.name = 'EngineError';
    this.code = code;
    if (cause) this.cause = cause;
  }
}

const TASKS = ANALYSIS_KINDS.map((kind) => Object.freeze({
  id: TASK_META[kind].id,
  kind,
  label: TASK_META[kind].label,
  schemaVersion: 2,
  promptVersion: PROMPT_VERSION,
  maxTokens: TASK_META[kind].maxTokens,
}));

export const manifest = Object.freeze({
  engineId: 'chinese',
  engineVersion: ENGINE_VERSION,
  displayName: '语文',
  subjectId: 'h_chinese',
  objectTypes: Object.freeze(['character', 'word', 'phrase', 'sentence', 'paragraph']),
  capabilities: Object.freeze({
    detect: true,
    analyze: true,
    validate: true,
    render: true,
    assessment: false,
    streaming: false,
  }),
  tasks: Object.freeze(TASKS),
  promptVersions: PROMPT_VERSIONS,
  schemaVersion: 2,
});

export function normalize(input) {
  if (input && typeof input === 'object' && typeof input.text === 'string') {
    return { text: normalizeText(input.text) };
  }
  return { text: normalizeText(input) };
}

export function detect(input) {
  const { text } = normalize(input);
  if (!text.trim()) {
    return { matched: false, subjectId: manifest.subjectId, confidence: 0, reasons: ['empty'] };
  }
  let han = 0;
  for (const ch of text) if (/\p{Script=Han}/u.test(ch)) han++;
  const ratio = han / Math.max(1, text.length);
  return {
    matched: han > 0,
    subjectId: manifest.subjectId,
    confidence: Number(Math.min(1, ratio * 1.4).toFixed(3)),
    reasons: han > 0 ? ['han-characters'] : ['no-han-characters'],
  };
}

function taskKind(inputKind, fallback) {
  return ANALYSIS_KINDS.includes(inputKind) ? inputKind : fallback;
}

function responseObject(response) {
  if (!response) return null;
  if (typeof response === 'string') return parseJsonLoose(response);
  if (response.parsed && typeof response.parsed === 'object') return response.parsed;
  if (typeof response.content === 'string') return parseJsonLoose(response.content);
  if (typeof response === 'object' && (response.title || response.gloss || response.sections)) return response;
  return null;
}

function toMarkdown(data) {
  const out = [];
  out.push('# ' + data.title);
  if (data.reading) out.push('读音：' + data.reading);
  if (data.gloss) out.push(data.gloss);
  if (data.tags.length) out.push('标签：' + data.tags.join(' · '));
  for (const n of data.notes) out.push('- ' + n.label + '：' + n.text);
  for (const s of data.sections) out.push('## ' + s.heading + '\n' + s.text);
  for (const e of data.examples) out.push('例：' + e.text + (e.note ? '（' + e.note + '）' : ''));
  for (const e of data.evidence) out.push('原文：' + e.quote);
  return out.join('\n\n');
}

/**
 * @param {{text:string,start?:number,end?:number,quote?:string,kind?:string,question?:string}} input
 * @param {{provider?:{chat:Function}, model?:string}} ctx
 */
export async function analyze(input, ctx = {}) {
  const started = Date.now();
  const { text } = normalize(input);
  const raw = input && typeof input === 'object' ? input : {};
  if (!text.trim()) throw new EngineError('empty_text', '没有可分析的原文');

  const range = trimRange({ text }, raw.start, raw.end);
  const quote = String(raw.quote || range.text || '').trim().slice(0, 300);
  if (!quote) throw new EngineError('empty_selection', '没有选中要分析的内容');

  let start = range.start;
  let end = range.end;
  if (!range.text || text.slice(start, end) !== quote) {
    const located = locateQuote(text, quote);
    if (located.status !== 'ok') {
      throw new EngineError('ambiguous_quote', '选中的文字在原文中无法唯一定位，请重新选择');
    }
    start = located.start;
    end = located.end;
  }

  const auto = classifySelection(quote);
  const kind = taskKind(raw.kind, auto.kind);
  const around = contextAround(text, start, end, 100);
  const provider = ctx && ctx.provider;
  if (!provider || typeof provider.chat !== 'function') {
    throw new EngineError('no_provider', '还没有配置 AI 服务');
  }

  const messages = messagesFor(kind, {
    text,
    quote: text.slice(start, end),
    before: around.before,
    after: around.after,
    question: raw.question || '',
  });
  let response;
  try {
    response = await provider.chat(messages, {
      maxTokens: maxTokensFor(kind),
      task: TASK_META[kind].id,
      promptVersion: PROMPT_VERSION,
    });
  } catch (err) {
    if (err && err.code === 'no_provider') throw err;
    throw new EngineError('upstream', String(err && err.message || err).slice(0, 300), err);
  }

  const parsed = responseObject(response);
  if (!parsed) throw new EngineError('invalid_output', '模型没有返回可解析的 JSON');

  let analysis;
  try {
    analysis = normalizeAnalysis(parsed, {
      kind,
      source: text,
      quote: text.slice(start, end),
      before: around.before,
      after: around.after,
      selection: { start, end },
    });
  } catch (err) {
    if (err instanceof AnalysisError) throw new EngineError(err.code, err.message, err);
    throw err;
  }

  const usage = (response && response.usage) || {};
  return {
    engineId: manifest.engineId,
    engineVersion: manifest.engineVersion,
    taskId: TASK_META[kind].id,
    promptVersion: PROMPT_VERSION,
    content: toMarkdown(analysis),
    contentFormat: 'markdown',
    structuredData: toPublicAnalysis(analysis),
    verificationStatus: 'unverified',
    model: (response && response.model) || ctx.model || 'unknown',
    usage,
    requestId: (response && response.requestId) || '',
    latencyMs: Date.now() - started,
    cacheHit: false,
    sourceRefs: [{ start, end, quote: text.slice(start, end) }],
    warnings: analysis.warnings.slice(),
  };
}

export function validate(output, input) {
  const data = output && (output.structuredData || output.analysis) || null;
  if (!data) return { ok: false, warnings: ['没有结构化结果'] };
  const warnings = Array.isArray(output.warnings) ? output.warnings.slice() : [];
  const source = normalizeText(input && typeof input === 'object' ? input.text : input);
  let ok = true;
  const evidence = Array.isArray(data.evidence) ? data.evidence : [];
  for (const e of evidence) {
    if (!Number.isInteger(e.start) || !Number.isInteger(e.end) || e.start < 0 || e.end > source.length
      || source.slice(e.start, e.end) !== e.quote) {
      ok = false;
      warnings.push('证据偏移与原文不一致：' + String(e.quote || '').slice(0, 24));
    }
  }
  return { ok, warnings };
}

/** 只输出可序列化的展示块；没有 class/style/像素，渲染器自己决定外观。 */
export function renderModel(result) {
  const data = result && (result.structuredData || result.analysis) || result;
  if (!data) return { blocks: [] };
  const blocks = [];
  blocks.push({ type: 'heading', level: 1, text: data.title || '分析' });
  const meta = [];
  if (data.kind) meta.push({ label: '类型', value: TASK_META[data.kind] ? TASK_META[data.kind].label : data.kind });
  if (data.reading) meta.push({ label: '读音', value: data.reading });
  if (meta.length) blocks.push({ type: 'meta', items: meta });
  if (data.gloss) blocks.push({ type: 'paragraph', text: data.gloss });
  if (data.tags && data.tags.length) blocks.push({ type: 'tags', items: data.tags.slice() });
  if (data.notes && data.notes.length) {
    blocks.push({ type: 'keyValues', items: data.notes.map((n) => ({ label: n.label, text: n.text })) });
  }
  if (data.sections && data.sections.length) {
    blocks.push({ type: 'sections', items: data.sections.map((s) => ({ heading: s.heading, text: s.text })) });
  }
  if (data.examples && data.examples.length) {
    blocks.push({ type: 'examples', items: data.examples.map((e) => ({ text: e.text, note: e.note })) });
  }
  if (data.evidence && data.evidence.length) {
    blocks.push({ type: 'evidence', items: data.evidence.map((e) => ({ quote: e.quote, note: e.note, start: e.start, end: e.end })) });
  }
  if (data.warnings && data.warnings.length) {
    for (const w of data.warnings) blocks.push({ type: 'note', text: w });
  }
  return { blocks };
}

export const chineseEngine = Object.freeze({
  manifest,
  normalize,
  detect,
  analyze,
  validate,
  renderModel,
});

export default chineseEngine;
