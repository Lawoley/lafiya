// Lafiya service worker — the app shell is cached so the PWA installs and
// opens fully offline, but a returning phone must never be stranded on a
// stale build: navigations and the app's own JS/CSS are NETWORK-FIRST
// (fresh copy wins whenever there is signal, cache is only the offline
// fallback), and each new worker skips waiting, clears every old cache and
// claims the open pages on activate. Visit data never passes through here;
// it lives in localStorage on the handset.
const CACHE = 'lafiya-shell-v6';
const SHELL = [
  '.',
  'index.html',
  'styles.css',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'js/app.js',
  'js/pipeline.js',
  'js/store.js',
  'js/core/parse-note.js',
  'js/core/danger-signs.js',
  'js/core/guidelines-data.js',
  'js/ai/router.js',
  'js/ai/ondevice.js',
  'js/ai/firebase-ai.js',
  'js/ai/firestore-sync.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network-first: try the network, cache the fresh copy as it arrives, and
// fall back to the cache only when the network fails (offline).
function networkFirst(request, offlineFallback) {
  return fetch(request).then((res) => {
    if (res && res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(request, copy)).catch(() => {});
    }
    return res;
  }).catch(() => caches.match(request, { ignoreSearch: true })
    .then((hit) => hit || (offlineFallback ? caches.match(offlineFallback) : undefined)));
}

// Cache-first for static assets that only change with a new cache version
// (icons, manifest): instant offline, replaced wholesale on activate.
function cacheFirst(request) {
  return caches.match(request, { ignoreSearch: true }).then(
    (hit) => hit || fetch(request).then((res) => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(request, copy)).catch(() => {});
      }
      return res;
    })
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;
  const isCodeOrPage = sameOrigin && (
    request.mode === 'navigate' ||
    request.destination === 'script' ||
    request.destination === 'style' ||
    /\.(?:html|js|css)$/.test(url.pathname)
  );
  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, 'index.html'));
  } else if (isCodeOrPage) {
    event.respondWith(networkFirst(request));
  } else {
    event.respondWith(cacheFirst(request));
  }
});
