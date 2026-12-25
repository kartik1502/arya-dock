const CACHE_NAME = 'arya-dock-v7';
const ASSETS = [
  '/',
  '/index.html',
  '/style.css',
  '/canvas.css',
  '/app.js',
  '/widget-api.js',
  '/widget-runtime.js',
  '/widgets/clock.js',
  '/widgets/label.js',
  '/widgets/note.js',
  '/widgets/checklist.js',
  '/widgets/counter.js',
  '/widgets/countdown.js',
  '/widgets/stat.js',
  '/widgets/gauge.js',
  '/widgets/chart.js',
  '/widgets/meters.js',
  '/widgets/topprocs.js',
  '/widgets/processes.js',
  '/widgets/media.js',
  '/widgets/progress.js',
  '/widgets/image.js',
  '/widgets/shortcut-grid.js',
  '/widgets/button.js',
  '/manifest.json',
  '/icon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS);
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  // Only handle GET requests
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  // Do not cache API, health check, or WebSocket upgrade requests
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws') || url.pathname === '/health') return;

  // Never cache request URLs containing sensitive credentials
  const hasAuthParams = url.searchParams.has('token') || url.searchParams.has('editKey');

  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200 && !hasAuthParams) {
          const responseClone = networkResponse.clone();
          void caches.open(CACHE_NAME)
            .then((cache) => cache.put(event.request, responseClone))
            .catch(() => {});
        }
        return networkResponse;
      })
      .catch(() => {
        return caches.match(event.request, { ignoreSearch: true }).then((cachedResponse) => {
          if (cachedResponse) return cachedResponse;
          // Fallback to cached index.html or root for navigation requests
          if (event.request.mode === 'navigate') {
            return caches.match('/index.html').then((res) => res || caches.match('/'));
          }
        });
      })
  );
});
