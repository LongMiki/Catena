const VERSION = '__CACHE_VERSION__';
const PRECACHE = /*__PRECACHE__*/ [];
const scope = self.registration.scope;
const appEntry = new URL('index.html', scope).href;
const cachePrefix = `catena-shell:${encodeURIComponent(scope)}:`;
const cacheName = cachePrefix + VERSION;
const staticUrls = new Set(PRECACHE.map((path) => new URL(path, scope).href));

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) =>
    cache.addAll([...staticUrls].map((url) => new Request(url, { cache: 'reload' })))
  ));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(cachePrefix) && key !== cacheName)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (event.request.mode === 'navigate') {
    url.search = '';
    if (url.href !== scope && url.href !== appEntry) return;
    event.respondWith((async () => {
      try {
        const response = await fetch(event.request);
        if (response.ok || response.status < 500) return response;
      } catch {
        // The installed shell is available when the network is unreachable.
      }
      const cache = await caches.open(cacheName);
      return (await cache.match(appEntry)) ?? Response.error();
    })());
  } else if (staticUrls.has(url.href)) {
    event.respondWith((async () => {
      const cache = await caches.open(cacheName);
      return (await cache.match(event.request)) ?? fetch(event.request);
    })());
  }
});
