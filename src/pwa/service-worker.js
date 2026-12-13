const VERSION = '__CACHE_VERSION__';
const PRECACHE = /*__PRECACHE__*/ [];
const scope = self.registration.scope;
const appEntry = new URL('index.html', scope).href;
const cachePrefix = `catena-shell:${encodeURIComponent(scope)}:`;
const cacheName = cachePrefix + VERSION;
const staticUrls = new Set(PRECACHE.map((path) => new URL(path, scope).href));

/**
 * A release is < 1 MB, so keeping several is cheap and an open tab may still be
 * importing hashed chunks from a build that is two releases old.
 */
const KEEP_RELEASES = 8;

/**
 * `ignoreVary` is required, not cosmetic. Static hosts (Vite preview, Netlify,
 * Cloudflare Pages, S3 behind a CDN) answer with `Vary: Origin`. The precache
 * fetch carries no `Origin` header, but `<script type="module" crossorigin>`
 * requests do — so a plain `match()` misses and the offline page silently falls
 * back to the network.
 */
const MATCH_OPTIONS = { ignoreVary: true };

async function matchIn(name, request) {
  try {
    const cache = await caches.open(name);
    return (await cache.match(request, MATCH_OPTIONS)) ?? null;
  } catch {
    return null;
  }
}

/** Active release first, then any retained release. */
async function matchStored(request) {
  const current = await matchIn(cacheName, request);
  if (current) return current;
  let keys = [];
  try {
    keys = await caches.keys();
  } catch {
    return null;
  }
  const retired = keys.filter((key) => key.startsWith(cachePrefix) && key !== cacheName).reverse();
  for (const key of retired) {
    const hit = await matchIn(key, request);
    if (hit) return hit;
  }
  return null;
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll([...staticUrls].map((url) => new Request(url, { cache: 'reload' })));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    let keys = [];
    try {
      keys = await caches.keys();
    } catch {
      keys = [];
    }
    const retired = keys.filter((key) => key.startsWith(cachePrefix) && key !== cacheName);
    const stale = retired.slice(0, Math.max(0, retired.length - KEEP_RELEASES));
    await Promise.all(stale.map((key) => caches.delete(key).catch(() => false)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

async function respond(event) {
  const isNavigate = event.request.mode === 'navigate';
  const target = isNavigate ? new Request(appEntry) : event.request;
  const cached = await matchStored(target);
  if (cached) return cached;
  try {
    return await fetch(event.request);
  } catch {
    // Never let respondWith reject: a rejected fetch event makes the browser show
    // its network error page, and a rejected subresource breaks a lazy chunk.
    if (isNavigate) {
      const shell = await matchStored(new Request(appEntry));
      if (shell) return shell;
    }
    return new Response('', { status: 504, statusText: 'Offline' });
  }
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (event.request.mode === 'navigate') {
    url.search = '';
    url.hash = '';
    // `scope`, `scope/` and `scope/index.html` all resolve to the same shell.
    const entry = url.href.endsWith('/') ? url.href + 'index.html' : url.href;
    if (entry !== appEntry) return;
  }

  event.respondWith(respond(event));
});
