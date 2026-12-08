// Offline app shell. Bump VERSION whenever any app file changes so phones pick up the update.
const VERSION = 'macro-v1.11.3';
const SHELL = [
  './', 'index.html', 'CHANGELOG.md', 'styles.css', 'manifest.webmanifest',
  'js/app.js', 'js/core.js', 'js/calc.js', 'js/db.js', 'js/api.js', 'js/food.js', 'js/plan.js', 'js/views.js', 'js/scanner.js', 'js/photos.js', 'js/ai.js', 'js/chat.js', 'js/localparse.js', 'js/restaurants.js', 'js/restaurant-data.js',
  'vendor/zxing-0.21.3.min.js', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', e => {
  // cache: 'reload' skips the browser's HTTP cache, so an update never installs stale files.
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== 'macro-images').map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // Product pictures from Open Food Facts: keep a copy so they show offline too.
  if (url.hostname === 'images.openfoodfacts.org') {
    e.respondWith(caches.open('macro-images').then(async cache => {
      const hit = await cache.match(e.request);
      if (hit) return hit;
      try { const r = await fetch(e.request); if (r.ok || r.type === 'opaque') cache.put(e.request, r.clone()); return r; }
      catch { return Response.error(); }
    }));
    return;
  }
  if (url.origin !== location.origin) return; // food APIs go straight to the network
  // App files: serve from cache instantly, refresh the cache in the background.
  e.respondWith(caches.open(VERSION).then(async cache => {
    const hit = await cache.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) cache.put(e.request, r.clone()); return r; }).catch(() => null);
    return hit || (await net) || cache.match('index.html');
  }));
});
