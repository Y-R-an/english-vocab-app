// Folio 的 PWA service worker：外壳立即装好；词库在后台补，API 永不走缓存。
const CACHE = 'evs-pwa-v126';
const SHELL = [
  '/public/spring.js','/public/guide.js','/public/vocabulary.js','/public/approval.js','/public/workspace.js','/public/contact.js','/public/toolbar.js','/public/toolbar.css',
  '/public/ambient.js','/public/light-field.js','/public/ledger.js','/public/custom.js','/public/reading.js',
  '/', '/index.html', '/public/home.html', '/public/folio-design.css',
  '/public/chinese.html', '/public/chinese.css', '/public/chinese.js',
  '/public/japanese.html', '/public/japanese.css', '/public/japanese.js',
  '/public/vendor/kuromoji/kuromoji.js',
  '/public/token-meter.js', '/src/context-sense.js', '/src/word-pos.js', '/public/context-review.js',
  '/public/notice.js', '/public/freq-sources.js', '/public/sheet-settings.js', '/public/watermark.js',
  '/public/select.html', '/public/select.css', '/public/select.js', '/public/source-editor.js',
  '/public/exam.html', '/public/exam.css', '/public/exam.js', '/src/exam-model.js',
  '/public/sheet.html', '/public/sheet.css', '/public/vendor/noto-serif-sc/400.css', '/public/sheet.js',
  '/public/ai.html', '/public/ai.css', '/public/ai.js', '/public/ai-config.js',
  '/public/account.js', '/public/account.css',
  '/public/history.css', '/public/history-drawer.js', '/public/local-history.js',
  '/public/pagenav.css', '/public/pagenav.js', '/public/action-dock.css', '/public/action-dock.js',
  '/public/subjects.css', '/public/home.js', '/public/subjects.js', '/public/subject.js', '/public/subject.html',
  '/subject/h_chinese/', '/subject/h_japanese/', '/subject/h_english/', '/subject/h_mathematics/', '/subject/h_physics/',
  '/subject/h_chemistry/', '/subject/h_biology/', '/subject/h_history/', '/subject/h_geography/',
  '/subject/h_politics/', '/subject/english/',
  '/public/flow.css', '/public/flow.js', '/public/lib/store.js', '/public/plain.css',
  '/public/theme.js', '/public/legal.html', '/public/legal.js',
  '/public/demo-data.js', '/public/practice.js', '/public/pwa.js', '/public/runtime.js', '/public/offline.html',
  '/public/icons/icon-192.png', '/public/icons/icon-512.png', '/public/icons/apple-touch-icon.png',
  '/public/icons/icon-32.png', '/public/icons/icon-64.png', '/public/icons/icon-maskable-512.png',
  '/public/icons/folio.svg', '/public/icons/folio-mark.svg',
  '/manifest.webmanifest',
  '/src/providers.js', '/src/tokenizer.js', '/src/lemmatize.js', '/src/dict.js',
  '/src/phrase-context.js', '/src/gap-phrase.js', '/src/blanks.js', '/src/freq-level.js', '/src/ai.js', '/src/lexicon.js',
  '/src/chinese/text.js', '/src/chinese/locator.js', '/src/chinese/schemas.js',
  '/src/chinese/prompts.js', '/src/chinese/engine.js',
  '/src/japanese/text.js', '/src/japanese/dictionary.js',
  '/src/japanese/ai.js', '/src/japanese/romaji.js', '/src/japanese/exam.js'
];
// 词库约 7MB（日语词典另约 5MB）。装壳只等这些壳；词库由页面在激活后发 warm-data 消息后台补。
const DATA = [
  '/src/data/gk.json', '/src/data/words.json', '/src/data/lemma.json',
  '/src/data/rel.json', '/src/data/zipf.json', '/src/data/exam-freq.json',
  '/src/data/jp-dict.json'
];

async function warmData() {
  const cache = await caches.open(CACHE);
  const hits = await Promise.all(DATA.map((url) => cache.match(url)));
  if (hits.every(Boolean)) return;
  await Promise.allSettled(DATA.map((url) => cache.add(url)));
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Revalidate the app shell even if an older HTTP cache still holds
    // the former meta-refresh landing page.
    await cache.addAll(SHELL.map(path=>new Request(path,{cache:'reload'})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('evs-pwa-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'warm-data') event.waitUntil(warmData());
});

async function cacheFirst(request) {
  const hit = await caches.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res && res.ok) (await caches.open(CACHE)).put(request, res.clone());
  return res;
}

async function staleWhileRevalidate(request) {
  const hit = await caches.match(request);
  const network = fetch(request).then((res) => {
    if (res && res.ok) {
      caches.open(CACHE).then((cache) => cache.put(request, res.clone()));
    }
    return res;
  }).catch(() => null);
  return hit || (await network) || Response.error();
}

// 云盘回读可能让本地服务保持连接却长时间没有响应。仅回退到当前版本的资源。
function networkFirst(request, event) {
  let timer;
  const cache = caches.open(CACHE);
  const entry=request.mode==='navigate' && ['/', '/index.html', '/public/home', '/public/home.html', '/public/select', '/public/select.html'].includes(new URL(request.url).pathname);
  const cached = () => cache.then(c => c.match(entry?'/public/select.html':request, {ignoreSearch:true})).catch(() => null);
  let update;
  const network = fetch(request,entry?{cache:'reload'}:undefined).then(async res => {
    if (res.ok) {
      // 等到文件内容实际可读，避免只收到响应头时就结束计时。
      const copy = res.clone();
      await copy.arrayBuffer();
      const fresh = res.clone();
      update = cache.then(c => c.put(request, fresh)).catch(() => {});
    }
    return res;
  }).catch(() => null).finally(() => clearTimeout(timer));
  const fallback = new Promise(resolve => {
    timer = setTimeout(() => resolve(cached()), 1200);
  });
  event.waitUntil(network.then(() => update));
  return Promise.race([network, fallback]).then(async result => {
    if (result) return result;
    const response = await network || await cached();
    if (response) return response;
    if (request.mode === 'navigate') return await caches.match('/public/offline.html') || Response.error();
    return Response.error();
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (req.mode === 'navigate' || /^\/public\/(select|exam|sheet)\.html$/.test(url.pathname)) {
    event.respondWith(networkFirst(req, event));
    return;
  }
  if (url.pathname.startsWith('/src/data/')) {
    event.respondWith(staleWhileRevalidate(req));
    return;
  }
  if (/\.(png|jpg|jpeg|webp|gif|svg|ico|woff2)$/i.test(url.pathname) || url.pathname.startsWith('/public/vendor/kuromoji/dict/')) {
    event.respondWith(cacheFirst(req));
    return;
  }
  if (/\.(js|css)(\?|$)/i.test(url.pathname)) {
    // 代码更新要立刻生效，不能拿旧脚本；断网或读取超时时才回缓存。
    event.respondWith(networkFirst(req, event));
    return;
  }
  if (/\.(json|webmanifest)(\?|$)/i.test(url.pathname)) {
    event.respondWith(staleWhileRevalidate(req));
  }
});
