const CACHE_PREFIX = 'zaeem-ai-';
const CACHE = `${CACHE_PREFIX}v3`;
const FILES = ['./', './index.html', './manifest.json', './icon.svg'];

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
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE)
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
