const CACHE_NAME = 'ara-bingo-caller-v3';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './cards.css',
  './app.js',
  './icon.svg',
  './manifest.webmanifest',
  './ui/render.mjs',
  './core/calls.mjs',
  './core/game.mjs',
  './core/cards.mjs',
  './core/audio.mjs',
  './core/rng.mjs',
  './core/voicePack.mjs',
  './core/persistence.mjs',
];

function isAppShellRequest(request, url) {
  if (request.mode === 'navigate') return true;
  if (url.pathname.endsWith('/')) return true;
  return /\.(html|js|mjs|css|webmanifest)$/i.test(url.pathname);
}

function shouldCache(resp) {
  return Boolean(resp && resp.ok && resp.type === 'basic' && !resp.redirected);
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const fetchPromise =
      request.mode === 'navigate'
        ? fetch(request)
        : fetch(request.url, { cache: 'no-cache' });
    const resp = await fetchPromise;
    if (shouldCache(resp)) {
      cache.put(request, resp.clone()).catch(() => {});
    }
    return resp;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    if (request.mode === 'navigate') {
      const shell = await cache.match('./index.html');
      if (shell) return shell;
    }
    return Response.error();
  }
}

async function staleWhileRevalidate(request, event) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  const networkPromise = fetch(request)
    .then((resp) => {
      if (shouldCache(resp)) {
        cache.put(request, resp.clone()).catch(() => {});
      }
      return resp;
    })
    .catch(() => cached || Response.error());

  if (cached) {
    event.waitUntil(networkPromise);
    return cached;
  }
  return networkPromise;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (isAppShellRequest(req, url)) {
    event.respondWith(networkFirst(req));
    return;
  }
  event.respondWith(staleWhileRevalidate(req, event));
});
