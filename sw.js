// Folio 的 PWA service worker：外壳立即装好；词库在后台补，API 永不走缓存。
const CACHE = 'evs-pwa-v12';
const SHELL = [
  '/', '/index.html',
  '/public/select.html', '/public/select.css', '/public/select.js',
  '/public/exam.html', '/public/exam.css', '/public/exam.js',
  '/public/sheet.html', '/public/sheet.css', '/public/sheet.js',
  '/public/ai.html', '/public/ai.css', '/public/ai.js', '/public/ai-config.js',
  '/public/account.js', '/public/account.css',
  '/public/history.css', '/public/history-drawer.js', '/public/local-history.js',
  '/public/pagenav.css', '/public/pagenav.js', '/public/action-dock.css', '/public/action-dock.js',
  '/public/flow.js', '/public/lib/store.js', '/public/plain.css',
  '/public/theme.js', '/public/legal.html', '/public/legal.js',
  '/public/demo-data.js', '/public/pwa.js', '/public/runtime.js', '/public/offline.html',
  '/public/icons/icon-192.png', '/public/icons/icon-512.png', '/public/icons/apple-touch-icon.png',
  '/public/icons/icon-32.png', '/public/icons/icon-64.png', '/public/icons/icon-maskable-512.png',
  '/public/icons/folio.svg',
  '/manifest.webmanifest',
  '/src/providers.js', '/src/tokenizer.js', '/src/lemmatize.js', '/src/dict.js',
  '/src/freq-level.js', '/src/ai.js', '/src/lexicon.js'
];
// 词库约 7MB。装壳只等这 44 个壳；词库由页面在激活后发 warm-data 消息后台补。
const DATA = [
  '/src/data/gk.json', '/src/data/words.json', '/src/data/lemma.json',
  '/src/data/rel.json', '/src/data/zipf.json', '/src/data/exam-freq.json'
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
    await cache.addAll(SHELL);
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

async function networkFirst(request) {
  try {
    const res = await fetch(request);
    if (res && res.ok) (await caches.open(CACHE)).put(request, res.clone());
    return res;
  } catch {
    const hit = await caches.match(request, { ignoreSearch: true });
    if (hit) return hit;
    return (await caches.match('/public/offline.html')) || Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (req.mode === 'navigate') {
    event.respondWith(networkFirst(req));
    return;
  }
  if (url.pathname.startsWith('/src/data/')) {
    event.respondWith(staleWhileRevalidate(req));
    return;
  }
  if (/\.(png|jpg|jpeg|webp|gif|svg|ico)$/i.test(url.pathname)) {
    event.respondWith(cacheFirst(req));
    return;
  }
  if (/\.(js|css)(\?|$)/i.test(url.pathname)) {
    // 代码更新要立刻生效，不能拿旧脚本；断网时才回缓存。
    event.respondWith(networkFirst(req));
    return;
  }
  if (/\.(json|webmanifest)(\?|$)/i.test(url.pathname)) {
    event.respondWith(staleWhileRevalidate(req));
  }
});
