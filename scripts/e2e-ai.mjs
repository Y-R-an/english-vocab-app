// 端到端：假模型 + 真 server + 真浏览器，验证「缺释义自动补」和「句子语法标注」。
// 用法：node scripts/e2e-ai.mjs [输出目录]
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';

const CWD = '/Users/ryanyang/Documents/dsh/english-vocab-app';
const OUT = process.argv[2] || CWD + '/docs';
const MOCK_PORT = 5399;
const PORT = 5398;
const CDP = 5400;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const mock = spawn('node', ['scripts/mock-llm.mjs'], { cwd: CWD, env: { ...process.env, MOCK_PORT: String(MOCK_PORT) }, stdio: 'ignore' });
const server = spawn('node', ['server.mjs'], {
  cwd: CWD,
  env: { ...process.env, PORT: String(PORT), DEEPSEEK_API_KEY: 'test-key', DEEPSEEK_BASE_URL: 'http://127.0.0.1:' + MOCK_PORT, DEEPSEEK_MODEL: 'mock-model' },
  stdio: 'ignore',
});
await sleep(1200);

const fail = [];
const ok = (cond, msg) => { if (!cond) fail.push(msg); console.log((cond ? 'PASS ' : 'FAIL ') + msg); };

// 1) 服务端状态与缓存
const st = await (await fetch('http://127.0.0.1:' + PORT + '/api/ai/status')).json();
ok(st.configured === true && st.model === 'mock-model', 'status 报已配置且模型可覆盖');
const body = { task: 'gloss', items: [{ w: 'redemption', ctx: 'People who generate tales of struggle and redemption' }] };
const call = async () => (await fetch('http://127.0.0.1:' + PORT + '/api/ai', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
const a1 = await call();
const a2 = await call();
ok(a1.ok && a1.items[0].zh === '赎回；救赎', '第一次调用拿到释义');
ok(a2.cached === true, '第二次命中磁盘缓存');

// 2) 浏览器里跑一遍真实交互
const udd = CWD + '/.e2e-profile';
rmSync(udd, { recursive: true, force: true });
mkdirSync(udd, { recursive: true });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
  '--remote-debugging-port=' + CDP, '--user-data-dir=' + udd, '--window-size=1467,825', 'about:blank',
], { stdio: 'ignore' });
await sleep(2200);
const tabs = await (await fetch('http://127.0.0.1:' + CDP + '/json/list')).json();
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
const evalJs = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result.result.value;

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1467, height: 825, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/public/select.html?showcase=1' });
await sleep(3600);

const sent = await evalJs(`(() => {
  const card = document.querySelector('.list li.sent');
  if (!card) return { err: 'no sentence card' };
  const body = card.querySelector('.sent-body');
  return {
    text: body ? body.textContent.trim() : '',
    marker: (card.querySelector('.mk') || {}).textContent,
    tri: !!card.querySelector('.mk .tri'),
    chips: [...card.querySelectorAll('.chip')].map((c) => c.textContent),
    main: (card.querySelector('.sent-main') || {}).textContent || '',
    foot: (card.querySelector('.ai-tag') || {}).textContent || '',
  };
})()`);
ok(!sent.err, '右栏出现句子卡片');
ok(sent.marker === 'who', '标记词 who 被单独拆出（实际：' + sent.marker + '）');
ok(sent.tri === true, '标记词上方有三角箭头');
ok(sent.chips.indexOf('定语从句') >= 0, '类型标签是定语从句（实际：' + sent.chips.join('/') + '）');
ok(sent.chips.some((c) => c.indexOf('先行词 People') === 0), '先行词标签是 People');
ok(/People\s*·\s*appear/.test(sent.main), '主干标出 People · appear（实际：' + sent.main + '）');
ok(sent.text.startsWith('People') && sent.text.endsWith('health.'), '整句文字与原文逐字一致');

// 3) 缺释义的词被自动补上，带 AI 标记
await evalJs("document.getElementById('basket').click()");
await sleep(1800);
const gloss = await evalJs(`(() => {
  const q = (k) => { const li = document.querySelector('.list li[data-key="' + k + '"]'); return li ? li.querySelector('.g').textContent : null; };
  return { redemption: q('redemption'), flawed: q('flawed'), everyone: q('everyone'), aiDots: document.querySelectorAll('.ai-dot').length };
})()`);
ok(gloss.redemption && gloss.redemption.indexOf('救赎') >= 0, 'redemption 由 AI 补出释义（' + gloss.redemption + '）');
ok(gloss.aiDots >= 1, 'AI 补的释义带 AI 标记（' + gloss.aiDots + ' 处）');
ok(gloss.everyone && gloss.everyone.indexOf('AI') < 0, '词库自带的释义不被打 AI 标记');
const ph = await evalJs(`(() => { const li = document.querySelector('.list li[data-key="by the end of"]'); return li ? li.querySelector('.g').textContent : null; })()`);
ok(ph && ph.indexOf('到……结束时') >= 0, '短语释义也由 AI 补上（' + ph + '）');

// 4) 刷新后仍然在（本地缓存），不重复打接口
await send('Page.reload');
await sleep(2600);
await evalJs("document.getElementById('basket').click()");
await sleep(600);
const after = await evalJs(`(() => {
  const li = document.querySelector('.list li[data-key="redemption"]');
  const card = document.querySelector('.list li.sent .mk');
  return { redemption: li ? li.querySelector('.g').textContent : null, marker: card ? card.textContent : null };
})()`);
ok(after.redemption && after.redemption.indexOf('救赎') >= 0, '刷新后释义来自本地缓存');
await evalJs("document.getElementById('basket').click()");
await sleep(600);
const after2 = await evalJs("(() => { const m = document.querySelector('.list li.sent .mk'); return m ? m.textContent : null; })()");
ok(after2 === 'who', '刷新后句法标注仍在（三角与标记词都回来了）');

mkdirSync(OUT, { recursive: true });
// 篮子摊开时的全列表（词/短语/句的 AI 释义都在这一张）
await evalJs("document.getElementById('basket').click()");
await sleep(900);
const shot1 = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
writeFileSync(OUT + '/ai-gloss.png', Buffer.from(shot1.result.data, 'base64'));
// 收回到「当前这一条」，拍句子卡片
await evalJs("document.getElementById('basket').click()");
await sleep(900);
const shot2 = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
writeFileSync(OUT + '/ai-sentence.png', Buffer.from(shot2.result.data, 'base64'));
console.log('saved ' + OUT + '/ai-gloss.png, ai-sentence.png');

ws.close(); chrome.kill(); server.kill(); mock.kill();
await sleep(400);
try { rmSync(udd, { recursive: true, force: true }); } catch {}
console.log(fail.length ? 'FAILED ' + fail.length : 'ALL PASS');
process.exit(fail.length ? 1 : 0);
