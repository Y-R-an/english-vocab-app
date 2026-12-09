// 用 CDP 直接截图：Chrome 158 的 --screenshot 偶发不写文件，走 DevTools 稳。
// 用法：node scripts/shot.mjs <url> <out.png> [宽 高]
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
const [url, out, W, H] = process.argv.slice(2);
const CWD = '/Users/ryanyang/Documents/dsh/english-vocab-app';
const PORT = 5311;
const server = spawn('node', ['server.mjs'], { env: Object.assign({}, process.env, { PORT: String(PORT) }), cwd: CWD, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 1000));
const udd = CWD + '/.shot-profile';
rmSync(udd, { recursive: true, force: true });
mkdirSync(udd, { recursive: true });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--remote-debugging-port=' + (PORT + 1), '--user-data-dir=' + udd, '--window-size=' + W + ',' + H, 'about:blank'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2200));
const tabs = await (await fetch('http://127.0.0.1:' + (PORT + 1) + '/json/list')).json();
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: Number(W), height: Number(H), deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url });
await new Promise((r) => setTimeout(r, 2600));
const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
console.log('saved', out);
ws.close(); chrome.kill(); server.kill();
// Chrome 的 profile 目录留着会越积越大，拍完就删
await new Promise((r) => setTimeout(r, 400));
try { rmSync(udd, { recursive: true, force: true }); } catch {}