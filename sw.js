// Lafiya service worker — the app shell is cached so the PWA installs and
// opens fully offline. Visit data never passes through here; it lives in
// localStorage on the handset.
const CACHE = 'lafiya-shell-v5';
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

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then(
      (hit) => hit || fetch(request).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(request, copy)).catch(() => {});
        return res;
      }).catch(() => caches.match('index.html'))
    )
  );
});
