import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('Token 用量按钮并入右下角按钮坞，三个页面都排在竖排最下方', async () => {
  const js = await readFile(new URL('../public/token-meter.js', import.meta.url), 'utf8');
  assert.match(js, /class="token-face" type="button" aria-expanded="false" aria-controls="token-breakdown"/);
  assert.doesNotMatch(js, /<details/);
  assert.match(js, /document\.querySelector\('\.dock, \.act-dock'\)/);
  assert.match(js, /if \(host\) host\.append\(meter\);/);
  assert.match(js, /meter\.dataset\.host = 'floating';/);
  assert.match(js, /meter\.className = 'token-meter';/);
});

test('选词台把 AI 状态与 Token 用量合并成一个入口，不再出现两个用量按钮', async () => {
  const [html, select, js] = await Promise.all([
    readFile(new URL('../public/select.html', import.meta.url), 'utf8'),
    readFile(new URL('../public/select.js', import.meta.url), 'utf8'),
    readFile(new URL('../public/token-meter.js', import.meta.url), 'utf8'),
  ]);
  assert.doesNotMatch(html, /data-dock="ai"/);
  assert.doesNotMatch(html, /id="ai-face"/);
  assert.equal((select.match(/mountTokenMeter\(/g) || []).length, 1);
  assert.match(select, /mountTokenMeter\([\s\S]*?\{ aiStatus: true \}\)/);
  assert.match(js, /options\.aiStatus/);
  assert.match(js, /class="token-ai"><i class="token-ai-dot" id="ai-dot"/);
  assert.match(js, /id="ai-tok"/);
  assert.match(js, /class="ai-set" href="\/public\/ai\.html"/);
});

test('临时计费基准不改写累计费用，金额保留三位小数',async()=>{
  const {money,reconcile}=await import('../public/ledger.js');
  assert.equal(money(60100000),'¥0.060');
  const a={total:50,gift:'0',spent:0,currency:'CNY',unknown:0};
  const b={...a,total:49.9,spent:100000000};
  assert.equal(reconcile(a,b),'与本地估算相符');
  for(const change of [{total:48},{total:55},{gift:'1'},{unknown:1},{total:50}]){
    assert.match(reconcile(a,{...b,...change}),/未调整|保留估算/);
  }
});

test('点击开合费用面板，详情和余额独立于文章计费', async()=>{
  const js=await readFile(new URL('../public/token-meter.js',import.meta.url),'utf8');
  assert.match(js,/money\(s.total-s.baseline\)/);
  assert.match(js,/kind:'reset'/);
  assert.match(js,/face.addEventListener\('click'/);
  assert.match(js,/api.deepseek.com\/user\/balance/);
  assert.doesNotMatch(js,/addEventListener\('pointerenter'/);
});

test('Token 面板与悬停桥样式：基础、独立兜底及按钮坞内布局', async () => {
  const [flow, dock, action] = await Promise.all([
    readFile(new URL('../public/flow.css', import.meta.url), 'utf8'),
    readFile(new URL('../public/dock.css', import.meta.url), 'utf8'),
    readFile(new URL('../public/action-dock.css', import.meta.url), 'utf8'),
  ]);
  assert.match(flow, /\.token-meter \{ display:none; \}/);
  assert.match(flow, /\.token-breakdown \{/);
  assert.match(flow, /\.token-breakdown\[hidden\] \{ display:none; \}/);
  assert.match(flow, /\.token-ai \{ display:flex;/);
  assert.match(flow, /\.token-ai-dot\[data-on="1"\] \{ background:#5fa86b;/);
  assert.match(flow, /\.token-rows > div:nth-child\(4\)/);
  assert.match(flow, /\.token-meter::after \{ content:''; position:absolute; z-index:21; display:none; \}/);
  assert.match(flow, /\.token-meter\.open::after \{ display:block; \}/);
  assert.match(flow, /\.token-meter\[data-host="floating"\] \.token-face \{/);
  assert.match(flow, /\.token-meter\[data-host="floating"\]\.open::after \{ left:0; right:0; bottom:100%; height:12px; \}/);
  assert.match(dock, /\.dock > \.token-meter \{[\s\S]*?position: relative;[\s\S]*?width: var\(--dock-size, 42px\);[\s\S]*?height: var\(--dock-size, 42px\);[\s\S]*?flex: 0 0 var\(--dock-size, 42px\);/);
  assert.match(dock, /\.dock > \.token-meter \.token-face \{[\s\S]*?width: 100%;[\s\S]*?height: 100%;[\s\S]*?border-radius: calc\(var\(--dock-size\) \/ 2\);/);
  assert.match(dock, /\.dock \.token-breakdown \{[\s\S]*?right: calc\(100% \+ 10px\);[\s\S]*?bottom: 0;/);
  assert.match(dock, /\.dock > \.token-meter\.open::after \{ top:0; bottom:0; right:100%; width:12px; \}/);
  assert.match(action, /\.act-dock > \.token-meter \{[\s\S]*?position: relative;[\s\S]*?width: var\(--dock-size, 42px\);[\s\S]*?height: var\(--dock-size, 42px\);[\s\S]*?flex: 0 0 var\(--dock-size, 42px\);/);
  assert.match(action, /\.act-dock > \.token-meter \.token-face \{[\s\S]*?width: 100%;[\s\S]*?height: 100%;[\s\S]*?border-radius: calc\(var\(--dock-size\) \/ 2\);/);
  assert.match(action, /\.act-dock \.token-breakdown \{[\s\S]*?right: calc\(100% \+ 10px\);[\s\S]*?bottom: 0;/);
  assert.match(action, /\.act-dock > \.token-meter\.open::after \{ top:0; bottom:0; right:100%; width:12px; \}/);
});

test('宽屏下考查和清单采用同款竖排圆角图标按钮，面板向左展开', async () => {
  const [action, exam, sheet] = await Promise.all([
    readFile(new URL('../public/action-dock.css', import.meta.url), 'utf8'),
    readFile(new URL('../public/exam.html', import.meta.url), 'utf8'),
    readFile(new URL('../public/sheet.html', import.meta.url), 'utf8'),
  ]);
  assert.doesNotMatch(action, /\.act-dock \{[^}]*position:\s*fixed/);
  assert.match(action, /\.act-pill \{[\s\S]*?width: var\(--dock-size, 42px\);[\s\S]*?height: var\(--dock-size, 42px\);[\s\S]*?border-radius: calc\(var\(--dock-size\) \/ 2\);/);
  assert.match(action, /\.act-pill:not\(\[data-pop\]\):hover,[\s\S]*?width: var\(--w, 168px\);/);
  assert.match(action, /@keyframes actPop \{\s*from \{ opacity: 0; transform: translateX\(6px\) scale\(\.97\); \}/);
  for (const html of [exam, sheet]) {
    assert.match(html, /class="act-pill[^"]*"[^>]*>[\s\n]*<svg class="act-ico"/);
  }
  assert.match(exam, /id="stats-btn"[^>]*title="考查工具" aria-label="考查工具"/);
  assert.doesNotMatch(exam, /id="confirm-range"/);
  assert.doesNotMatch(exam, /id="gen"/);
  assert.match(sheet, /id="paper-btn"[^>]*aria-label="清单设置"/);
});

test('三个流式页面都加载用量按钮，打印和打开历史时隐藏', async () => {
  const [select, exam, sheet, flow] = await Promise.all([
    readFile(new URL('../public/select.js', import.meta.url), 'utf8'),
    readFile(new URL('../public/exam.js', import.meta.url), 'utf8'),
    readFile(new URL('../public/sheet.js', import.meta.url), 'utf8'),
    readFile(new URL('../public/flow.css', import.meta.url), 'utf8'),
  ]);
  for (const js of [select, exam, sheet]) {
    assert.match(js, /import \{ mountTokenMeter(?:, newUsageId)? \} from '\.\/token-meter\.js';/);
    assert.match(js, /mountTokenMeter\(/);
  }
  assert.match(flow, /body:is\(\.print-a4,\.history-open\) \.token-meter \{ visibility:hidden; pointer-events:none; \}/);
});

test('三个工作页面的工具在竖屏及上下分栏时横排，弹层向上展开', async () => {
  const flow = await readFile(new URL('../public/flow.css', import.meta.url), 'utf8');
  assert.match(flow, /--dock-size:\s*42px;/);
  assert.match(flow, /@media screen and \(width < 904px\), screen and \(orientation:portrait\)[\s\S]*?--corner-direction: row;/);
  assert.match(flow, /:is\(#dock,#exam-dock,#sheet-dock\) \.token-breakdown\s*\{[^}]*translate:-50% 0;[^}]*bottom:calc\(var\(--corner-y\) \+ var\(--dock-size\) \+ 10px/);
});

test('三个页面的工具组只在共享导航中显示', async () => {
  const css = await readFile(new URL('../public/toolbar.css', import.meta.url), 'utf8');
  assert.match(css, /body > :is\(\.dock,\.act-dock\) \{display:none/);
  assert.match(css, /#pagenav \.tool-strip > \[data-group\]:not\(\[hidden\]\)[^}]*display:flex/);
  assert.match(css, /html\[data-tools=bottom\] #pagenav \.tool-strip \{[^}]*overflow-x:auto/);
  assert.match(css, /html\[data-tools=bottom\] #pagenav \[data-tool\] \{touch-action:pan-x/);
  for(const page of ['select','exam','sheet']){
    const html = await readFile(new URL('../public/'+page+'.html', import.meta.url), 'utf8');
    assert.match(html, /class="workspace-start" role="status"/);
  }
});
