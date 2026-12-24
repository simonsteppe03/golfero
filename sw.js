// sw.js — offline support for Golfero.
// App files: cache-first (fast, works offline on the course), refreshed in the background
// (stale-while-revalidate) so a new version is used the next time the app opens.
// Other domains (weather API) are not handled here. The page is never reloaded.
// Bump VERSION to force a full fresh precache.

const VERSION = 'golfero-v4';

// Required app files: install fails if one of these cannot be fetched.
const CORE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/store.js',
  './js/stats.js',
  './js/courses.js',
  './js/geo.js',
  './js/weather.js',
  './js/ui.js',
  './js/weatherline.js',
  './js/scorecard.js',
  './js/screens/home.js',
  './js/screens/newround.js',
  './js/screens/addcourse.js',
  './js/screens/score.js',
  './js/screens/finish.js',
  './js/screens/rounds.js',
  './js/screens/records.js',
  './js/screens/measure.js',
  './js/screens/settings.js'
];

// Icons: cached when possible, but never block installation.
const OPTIONAL = [
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await cache.addAll(CORE.map(url => new Request(url, { cache: 'reload' })));
    await Promise.all(OPTIONAL.map(url =>
      cache.add(new Request(url, { cache: 'reload' })).catch(() => {})
    ));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return; // weather API etc.: straight to network

  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const cached = await cache.match(req, { ignoreSearch: true });

    // Background refresh (revalidates with the server, ignores the HTTP cache).
    const refresh = fetch(req, { cache: 'no-cache' })
      .then(res => {
        if (res && res.ok && res.type === 'basic') {
          return cache.put(req, res.clone()).then(() => res);
        }
        return res;
      });

    if (cached) {
      event.waitUntil(refresh.catch(() => {}));
      return cached;
    }

    try {
      return await refresh;
    } catch (e) {
      // Offline and not cached: for page navigations fall back to the app shell.
      if (req.mode === 'navigate') {
        const shell = await cache.match('./', { ignoreSearch: true }) || await cache.match('./index.html');
        if (shell) return shell;
      }
      throw e;
    }
  })());
});
