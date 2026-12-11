// KEY MASTER service worker: app shell offline, API always from network.
const V = 'km-v3';
const SHELL = ['/app/', '/app/app.css?v=1', '/app/app.js?v=1', '/app/img/key.png', '/app/img/satin.jpg', '/app/img/icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.pathname.startsWith('/api/')) return;
  if (u.origin === location.origin && u.pathname.startsWith('/app/')) {
    // network first, so updates arrive immediately; cache as fallback offline
    e.respondWith(fetch(e.request).then(r => { if (r.status === 200 && !e.request.headers.has('range')) { const cp = r.clone(); caches.open(V).then(c => c.put(e.request, cp)).catch(() => {}); } return r; })
      .catch(() => caches.match(e.request).then(r => r || caches.match('/app/'))));
  }
});
