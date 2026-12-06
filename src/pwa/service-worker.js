const VERSION = '__CACHE_VERSION__';
const PRECACHE = /*__PRECACHE__*/ [];
const scope = self.registration.scope;
const appEntry = new URL('index.html', scope).href;
const cachePrefix = `catena-shell:${encodeURIComponent(scope)}:`;
const cacheName = cachePrefix + VERSION;
const staticUrls = new Set(PRECACHE.map((path) => new URL(path, scope).href));

/**
 * `ignoreVary` is required, not cosmetic. Static hosts (Vite preview, Netlify,
 * Cloudflare Pages, S3 behind a CDN) answer with `Vary: Origin`. The precache
 * fetch carries no `Origin` header, but `<script type="module" crossorigin>`
 * requests do — so a plain `match()` misses and the offline page silently falls
 * back to the network and fails. Every precached URL is immutable and unique, so
 * ignoring Vary is safe here.
 */
const MATCH_OPTIONS = { ignoreVary: true };

/**
 * Look in the active release first, then in the retained previous release.
 * Older releases are kept for a while because a page that was opened before an
 * upgrade is still running the old bundle and may lazily import old chunk URLs.
 */
async function matchStored(request) {
  const current = await caches.open(cacheName).then((cache) => cache.match(request, MATCH_OPTIONS));
  if (current) return current;
  const previous = (await caches.keys()).filter((key) => key.startsWith(cachePrefix) && key !== cacheName);
  for (const key of previous.reverse()) {
    const hit = await caches.open(key).then((cache) => cache.match(request, MATCH_OPTIONS));
    if (hit) return hit;
  }
  return null;
}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) =>
    cache.addAll([...staticUrls].map((url) => new Request(url, { cache: 'reload' })))
  ));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const previous = (await caches.keys()).filter((key) => key.startsWith(cachePrefix) && key !== cacheName);
    // Keep exactly one retired release; older ones can never be needed again.
    const retired = previous.slice(0, Math.max(0, previous.length - 1));
    await Promise.all(retired.map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (event.request.mode === 'navigate') {
    url.search = '';
    // `scope`, `scope/` and `scope/index.html` all resolve to the same shell.
    const entry = url.href.endsWith('/') ? url.href + 'index.html' : url.href;
    if (entry !== appEntry) return;
    event.respondWith((async () => (await matchStored(new Request(appEntry))) ?? fetch(event.request))());
    return;
  }

  event.respondWith((async () => (await matchStored(event.request)) ?? fetch(event.request))());
});
