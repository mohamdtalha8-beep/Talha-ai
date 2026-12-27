const CACHE_PREFIX = 'talha-ai-';
const LEGACY_PREFIX = 'zaeem-ai-';
const CACHE = `${CACHE_PREFIX}v1`;
const FILES = [
  './',
  './index.html',
  './manifest.json',
  './icon.svg',
  './css/style.css',
  './js/config.js',
  './js/storage.js',
  './js/markdown.js',
  './js/voice.js',
  './js/api.js',
  './js/app.js',
];

function isCacheable(response) {
  if (!response || response.status !== 200 || response.type !== 'basic' || response.redirected) {
    return false;
  }
  const cacheControl = response.headers.get('cache-control') || '';
  return !/\bno-store\b/i.test(cacheControl);
}

function putInCache(request, response) {
  if (!isCacheable(response)) return Promise.resolve();
  const copy = response.clone();
  return caches
    .open(CACHE)
    .then((cache) => cache.put(request, copy))
    .catch(() => {});
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' })))
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                (key.startsWith(CACHE_PREFIX) && key !== CACHE) ||
                key.startsWith(LEGACY_PREFIX)
            )
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (request.headers.has('range')) return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (url.origin !== self.location.origin) return;
  if (url.pathname === self.location.pathname) return;

  // Never cache API endpoints (e.g. Cloudflare Pages Functions /api/*)
  const basePath = self.location.pathname.replace(/[^/]*$/, '');
  if (url.pathname.startsWith(`${basePath}api/`)) return;

  const isHTML =
    request.mode === 'navigate' ||
    (request.headers.get('accept') || '').includes('text/html');

  const networkPromise = fetch(request).then((response) => ({
    response,
    cachePromise: putInCache(request, response),
  }));

  event.waitUntil(
    networkPromise.then(
      ({ cachePromise }) => cachePromise,
      () => {}
    )
  );

  if (isHTML) {
    event.respondWith(
      networkPromise
        .then(({ response }) => response)
        .catch(() =>
          caches
            .match(request)
            .then((hit) => hit || caches.match('./index.html'))
            .then((hit) => hit || Response.error())
        )
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return networkPromise.then(
        ({ response }) => response,
        () => Response.error()
      );
    })
  );
});
