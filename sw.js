/* Vicks Market service worker — shell caching + offline fallback.
   Same-origin GET only. /api/* is never touched (accounts, publishing, OAuth stay live). */
const VERSION = 'vm-shell-v4';
const SHELL = ['/', '/app.css', '/platform-client.js', '/store-pro.js', '/guard.js', '/moderation.js', '/manifest.webmanifest', '/app-icon-192.png', '/app-icon-512.png', '/apple-touch-icon.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      .then((cache) => Promise.all(SHELL.map((u) => cache.add(new Request(u, { cache: 'reload' })).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('vm-shell-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function cacheable(response) {
  if (!response || response.status !== 200 || response.type !== 'basic') return false;
  const cc = (response.headers.get('cache-control') || '').toLowerCase();
  return !cc.includes('no-store') && !cc.includes('private');
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;                 // CDN fonts/icons: let the browser handle them
  if (url.pathname.startsWith('/api/') || url.pathname === '/api') return; // never cache API / auth
  if (url.pathname === '/sw.js') return;
  if (req.headers.has('range')) return;                              // media seeking

  const isNav = req.mode === 'navigate';
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    try {
      const fresh = await fetch(req);                                // network first → never stale after a deploy
      if (cacheable(fresh)) {
        const key = isNav ? '/' : req;
        if (!isNav || url.search === '' || url.search === '?source=app') cache.put(key, fresh.clone());
      }
      return fresh;
    } catch (err) {
      const hit = (await cache.match(isNav ? '/' : req, { ignoreSearch: !isNav })) || (isNav ? await cache.match('/') : undefined);
      if (hit) return hit;
      if (isNav) return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:sans-serif;text-align:center;padding:3rem" dir="rtl"><h2>لا يوجد اتصال بالإنترنت</h2><p>تحقق من الاتصال ثم حاول مرة أخرى.</p>', { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      return Response.error();
    }
  })());
});
