// 端到端：假模型 + 真 server + 真浏览器，验证「缺释义自动补」和「句子语法标注」。
// 用法：node scripts/e2e-ai.mjs [输出目录]
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';

const CWD = '/Users/ryanyang/Documents/dsh/english-vocab-app';
const OUT = process.argv[2] || CWD + '/docs';
// 每次用独立端口与 profile：上次失败残留的 Chrome/服务端不会污染这次结果。
const RUN = process.pid;
const MOCK_PORT = 5398 + (RUN % 300);
const PORT = MOCK_PORT + 1;
const CDP = PORT + 1;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const mock = spawn('node', ['scripts/mock-llm.mjs'], { cwd: CWD, env: { ...process.env, MOCK_PORT: String(MOCK_PORT) }, stdio: 'ignore' });
const server = spawn('node', ['server.mjs'], {
  cwd: CWD,
  env: { ...process.env, PORT: String(PORT), DEEPSEEK_API_KEY: 'test-key', DEEPSEEK_BASE_URL: 'http://127.0.0.1:' + MOCK_PORT, DEEPSEEK_MODEL: 'mock-model', ADMIN_EMAIL: 'e2e@test.local', ADMIN_PASSWORD: 'e2e-pass-123' },
  stdio: 'ignore',
});
await sleep(1200);

const fail = [];
const ok = (cond, msg) => { if (!cond) fail.push(msg); console.log((cond ? 'PASS ' : 'FAIL ') + msg); };

// 云端 AI 需要登录：用启动时建的管理员登一次，后续 fetch 与浏览器共用这个 session。
let loginRes = null;
for (let i = 0; i < 20; i++) {
  try {
    loginRes = await fetch('http://127.0.0.1:' + PORT + '/api/auth/login', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'e2e@test.local', password: 'e2e-pass-123' }),
    });
    if (loginRes.status === 200) break;
  } catch {}
  await sleep(300);
}
const setCookie = loginRes ? loginRes.headers.get('set-cookie') || '' : '';
const sid = (setCookie.match(/sid=([^;]+)/) || [])[1] || '';
ok(Boolean(sid), 'e2e 管理员登录成功');
const AUTH = { cookie: 'sid=' + sid };

// 1) 服务端状态与缓存
const st = await (await fetch('http://127.0.0.1:' + PORT + '/api/ai/status')).json();
ok(st.configured === true && st.model === 'mock-model', 'status 报已配置且模型可覆盖');
const body = { task: 'gloss', items: [{ w: 'redemption', ctx: 'People who generate tales of struggle and redemption' }] };
const call = async () => (await fetch('http://127.0.0.1:' + PORT + '/api/ai', { method: 'POST', headers: { 'content-type': 'application/json', ...AUTH }, body: JSON.stringify(body) })).json();
const a1 = await call();
const a2 = await call();
ok(a1.ok && a1.items[0].zh === '赎回；救赎', '第一次调用拿到释义');
ok(a2.cached === true, '第二次命中磁盘缓存');

// 2) 浏览器里跑一遍真实交互
const udd = CWD + '/.e2e-profile-' + RUN;
rmSync(udd, { recursive: true, force: true });
mkdirSync(udd, { recursive: true });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
  '--remote-debugging-port=' + CDP, '--user-data-dir=' + udd, '--window-size=1467,825', 'about:blank',
], { stdio: 'ignore' });

// 无论断言失败还是异常退出，都收掉本轮的 Chrome/服务端，避免下一轮连到旧页面或旧缓存。
let ws = null;
let cleaned = false;
function cleanup() {
  if (cleaned) return;
  cleaned = true;
  try { if (ws) ws.close(); } catch {}
  for (const p of [chrome, server, mock]) { try { p.kill('SIGKILL'); } catch {} }
  try { rmSync(udd, { recursive: true, force: true }); } catch {}
}
process.on('exit', cleanup);
process.on('SIGINT', () => { cleanup(); process.exit(130); });
process.on('uncaughtException', (e) => { console.error(e); cleanup(); process.exit(1); });
process.on('unhandledRejection', (e) => { console.error(e); cleanup(); process.exit(1); });

await sleep(2200);
const tabs = await (await fetch('http://127.0.0.1:' + CDP + '/json/list')).json();
ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
const evalJs = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result.result.value;
const waitFor = async (expr, timeout = 10000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await evalJs(expr)) return true;
    await sleep(200);
  }
  return false;
};

await send('Page.enable');
await send('Runtime.enable');
await send('Network.enable');
await send('Network.setCookie', { name: 'sid', value: sid, url: 'http://127.0.0.1:' + PORT });
await send('Emulation.setDeviceMetricsOverride', { width: 1467, height: 825, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/public/select.html?showcase=1' });
await sleep(3600);

// 句卡默认是缩略态，点一下才展开成完整卡；直接取 .list li.sent 会取到缩略卡。
await waitFor("!!document.querySelector('#sentences li.sent')", 12000);
await evalJs("(() => { const c = document.querySelector('#sentences li.sent.compact'); if (c) c.click(); return !!c; })()");
await waitFor("!!document.querySelector('#sentences li.sent:not(.compact)')", 8000);
await sleep(200);
const sent = await evalJs(`(() => {
  const card = document.querySelector('.list li.sent:not(.compact)') || document.querySelector('.list li.sent');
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
ok(gloss.redemption && /救赎|赎回/.test(gloss.redemption), 'redemption 有释义（' + gloss.redemption + '）');
ok(gloss.aiDots >= 1, 'AI 补的释义带 AI 标记（' + gloss.aiDots + ' 处）');
ok(gloss.everyone && gloss.everyone.indexOf('AI') < 0, '词库自带的释义不被打 AI 标记');
const ph = await evalJs(`(() => { const li = document.querySelector('.list li[data-key="by the end of"]'); return li ? li.querySelector('.g').textContent : null; })()`);
ok(ph && ph.indexOf('到……结束时') >= 0, '短语释义也由 AI 补上（' + ph + '）');

// 4) 刷新后仍然在（本地缓存），不重复打接口
await send('Page.reload');
await sleep(2600);
await evalJs("document.getElementById('basket').click()");
await sleep(600);
await waitFor("!!document.querySelector('#sentences li.sent')", 8000);
await evalJs("(() => { const c = document.querySelector('#sentences li.sent.compact'); if (c) c.click(); return !!c; })()");
await waitFor("!!document.querySelector('#sentences li.sent:not(.compact)')", 8000);
await sleep(200);
const after = await evalJs(`(() => {
  const li = document.querySelector('.list li[data-key="redemption"]');
  const card = document.querySelector('.list li.sent .mk');
  return { redemption: li ? li.querySelector('.g').textContent : null, marker: card ? card.textContent : null };
})()`);
ok(after.redemption && /救赎|赎回/.test(after.redemption), '刷新后释义仍在（本地缓存）');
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


// 5) 语文工作台：真 server + mock，选中单字→分析→存卡→移动端
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/public/chinese.html?sample=1' });
await sleep(2600);
const zhSel = await evalJs(`(() => {
  const s = [...document.querySelectorAll('#zh-doc .zh-tok')].find((x) => x.textContent.includes('谪'));
  if (!s) return { err: 'no han token', url: location.href, tokens: document.querySelectorAll('#zh-doc .zh-tok').length, html: document.getElementById('zh-doc').innerHTML.slice(0, 300) };
  s.click();
  return {
    quote: document.getElementById('zh-quote-text').textContent,
    meta: document.getElementById('zh-quote-meta').textContent,
    disabled: document.getElementById('zh-analyze').disabled,
    marks: document.querySelectorAll('.zh-mark').length,
  };
})()`);
ok(!zhSel.err, '语文页出现可点的汉字 token');
ok(zhSel.quote === '谪', '点“谪”选中单字（实际：' + zhSel.quote + '）');
ok(/字/.test(zhSel.meta) && /第 1 段/.test(zhSel.meta), '选区信息标出字与段落（实际：' + zhSel.meta + '）');
ok(zhSel.disabled === false, '选中后分析按钮可用');
ok(zhSel.marks >= 1, '选区覆盖层画出来了');

await evalJs("document.getElementById('zh-analyze').click()");
let zhState = null;
for (let i = 0; i < 30; i++) {
  await sleep(300);
  zhState = await evalJs(`(() => {
    const a = document.querySelector('.zh-analysis');
    return {
      ready: !!a,
      title: a ? a.querySelector('.zh-analysis-title').textContent : '',
      gloss: a ? (a.querySelector('.zh-gloss') || {}).textContent : '',
      evidence: a ? a.querySelectorAll('.zh-evidence').length : 0,
      error: (document.querySelector('.zh-error') || {}).textContent || '',
      saveHidden: document.getElementById('zh-save').hidden,
      toast: document.getElementById('zh-toast').textContent,
    };
  })()`);
  if (zhState.ready || zhState.error) break;
}
ok(zhState.ready, 'mock 中文分析渲染成功' + (zhState.error ? '（错误：' + zhState.error + '）' : ''));
ok(zhState.title && zhState.title.indexOf('谪') >= 0, '分析标题带上选中字（实际：' + zhState.title + '）');
ok(zhState.gloss && zhState.gloss.indexOf('模拟释义') >= 0, '释义渲染出来');
ok(zhState.evidence >= 1, '原文证据渲染出来');
ok(zhState.saveHidden === false, '分析完成后“存为卡片”出现');

mkdirSync(OUT, { recursive: true });
const zhShot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
writeFileSync(OUT + '/zh-analysis.png', Buffer.from(zhShot.result.data, 'base64'));

await evalJs("document.getElementById('zh-save').click()");
await sleep(500);
const zhSaved = await evalJs(`(() => ({
  count: document.getElementById('zh-card-count').textContent,
  toast: document.getElementById('zh-toast').textContent,
  stored: JSON.parse(localStorage.getItem('evs-zh-cards-v1') || '[]').length,
}))()`);
ok(zhSaved.count === '1' && zhSaved.stored === 1, '存卡后卡片数为 1');
ok(zhSaved.toast === '已存为卡片', '存卡提示正确');
await evalJs("document.getElementById('zh-cards-open').click()");
await sleep(400);
const zhDrawer = await evalJs(`(() => ({
  hidden: document.getElementById('zh-cards').hidden,
  cards: document.querySelectorAll('.zh-card').length,
  title: (document.querySelector('.zh-card-open strong') || {}).textContent || '',
}))()`);
ok(zhDrawer.hidden === false && zhDrawer.cards === 1, '卡片抽屉显示 1 张卡');
ok(zhDrawer.title.indexOf('谪') >= 0, '卡片标题保留分析标题');
const zhCardShot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
writeFileSync(OUT + '/zh-cards.png', Buffer.from(zhCardShot.result.data, 'base64'));
await evalJs("document.getElementById('zh-cards-close').click()");
await sleep(300);

await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
await send('Page.reload');
await sleep(2200);
const zhMobile = await evalJs(`(() => ({
  width: window.innerWidth,
  scrollWidth: document.documentElement.scrollWidth,
  docWidth: document.getElementById('zh-doc').getBoundingClientRect().width,
  cards: document.getElementById('zh-card-count').textContent,
  text: document.getElementById('zh-doc').textContent.slice(0, 12),
}))()`);
ok(zhMobile.width === 390, '移动端视口 390');
ok(zhMobile.scrollWidth <= 391, '移动端没有横向溢出（' + zhMobile.scrollWidth + '）');
ok(zhMobile.docWidth > 280 && zhMobile.docWidth <= 390, '移动端正文宽度合理（' + Math.round(zhMobile.docWidth) + '）');
ok(zhMobile.cards === '1' && zhMobile.text.indexOf('庆历') >= 0, '刷新后原文与卡片仍在');
const zhMobileShot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
writeFileSync(OUT + '/zh-mobile.png', Buffer.from(zhMobileShot.result.data, 'base64'));
console.log('saved ' + OUT + '/zh-analysis.png, zh-cards.png, zh-mobile.png');

cleanup();
await sleep(400);
console.log(fail.length ? 'FAILED ' + fail.length : 'ALL PASS');
process.exit(fail.length ? 1 : 0);
