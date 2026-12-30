import test from 'node:test';
import assert from 'node:assert/strict';
import { PROVIDER_PRESETS, normalizeProvider, providerFingerprint, providerCost, normalizeBaseUrl, providerHost, isPrivateHost } from '../src/providers.js';

test('normalizeProvider 去掉尾斜杠、补默认值，坏地址返回 null', () => {
  const p = normalizeProvider({
    id: 'My-DeepSeek!', label: ' 我的 DeepSeek ', kind: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com///', model: 'deepseek-chat ',
    apiKey: ' sk-test ', priceIn: '2', priceOut: '8',
  });
  assert.equal(p.id, 'my-deepseek');
  assert.equal(p.label, '我的 DeepSeek');
  assert.equal(p.baseUrl, 'https://api.deepseek.com');
  assert.equal(p.model, 'deepseek-chat');
  assert.equal(p.apiKey, 'sk-test');
  assert.equal(p.priceIn, 2);
  assert.equal(p.priceOut, 8);
  assert.equal(normalizeProvider({ kind: 'openai-compatible', baseUrl: 'ftp://x', model: 'm' }), null);
  assert.equal(normalizeProvider({ kind: 'openai-compatible', baseUrl: 'https://x', model: '' }), null);
});

test('normalizeBaseUrl 只接受 http/https，去掉尾斜杠', () => {
  assert.equal(normalizeBaseUrl('http://127.0.0.1:11434/v1/'), 'http://127.0.0.1:11434/v1');
  assert.equal(normalizeBaseUrl(''), '');
  assert.equal(normalizeBaseUrl('javascript:alert(1)'), '');
});

test('providerFingerprint 不含 Key，地址或模型不同就不同', () => {
  const a = normalizeProvider({ id: 'x', baseUrl: 'https://a.example/v1', model: 'm1', apiKey: 'k1' });
  const b = normalizeProvider({ id: 'x', baseUrl: 'https://a.example/v1', model: 'm1', apiKey: 'k2' });
  const c = normalizeProvider({ id: 'x', baseUrl: 'https://b.example/v1', model: 'm1', apiKey: 'k1' });
  assert.equal(providerFingerprint(a), providerFingerprint(b));
  assert.notEqual(providerFingerprint(a), providerFingerprint(c));
});

test('providerCost 按单价估算，没填单价只回 tokens', () => {
  const usage = { prompt_tokens: 1000, completion_tokens: 500 };
  const priced = providerCost(usage, { priceIn: 2, priceOut: 8 });
  assert.equal(priced.totalTokens, 1500);
  assert.equal(priced.costYuan, (1000 * 2 + 500 * 8) / 1e6);
  const free = providerCost(usage, {});
  assert.equal(free.costYuan, null);
  assert.equal(free.priced, false);
});

test('providerHost / isPrivateHost 识别本机与内网', () => {
  const p = normalizeProvider({ baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen' });
  assert.equal(providerHost(p), '127.0.0.1');
  for (const h of ['127.0.0.1', 'localhost', '10.0.0.2', '192.168.1.3', '172.16.0.1', '172.31.255.9', '169.254.1.1', '::1', 'fd00::1']) {
    assert.equal(isPrivateHost(h), true, h);
  }
  for (const h of ['api.deepseek.com', '8.8.8.8', '172.32.0.1', 'example.com']) {
    assert.equal(isPrivateHost(h), false, h);
  }
});

test('预置里有 DeepSeek、OpenAI、Ollama 和自定义', () => {
  const ids = PROVIDER_PRESETS.map((p) => p.id);
  for (const id of ['deepseek', 'openai', 'ollama', 'custom']) assert.ok(ids.includes(id));
  const ollama = PROVIDER_PRESETS.find((p) => p.id === 'ollama');
  assert.match(ollama.baseUrl, /127\.0\.0\.1/);
});

test('providerCost retains a total even without a breakdown', () => {
  assert.equal(providerCost({total_tokens:721}).totalTokens,721);
});
