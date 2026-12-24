// sw.js — offline support for Golfero.
// App files: cache-first (fast, works offline on the course), refreshed in the background
// (stale-while-revalidate) so a new version is used the next time the app opens.
// Other domains (weather API) are not handled here. The page is never reloaded.
// Bump VERSION to force a full fresh precache.
// Course map: satellite tiles and vendor/maplibre/* are handled by js/map/sw-tiles.js
// (runtime caches that survive app updates). A failure there never breaks the app shell.

// Club hole drawings (img/holes/*) are handled by js/map/sw-holes.js (runtime cache, prefetch on request).

try {
  importScripts('./js/map/sw-tiles.js');
} catch (e) { /* map caching unavailable; app keeps working */ }
try {
  importScripts('./js/map/sw-holes.js');
} catch (e) { /* drawing caching unavailable; app keeps working */ }

try {
  importScripts('./js/map/sw-world3d.js');
} catch (e) { /* 3D caching unavailable; app keeps working */ }

const VERSION = 'golfero-v13';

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
  './js/screens/settings.js',
  './js/map/coursemap.js',
  './js/map/coursemap.css',
  './js/map/cleydael-geo.js',
  './js/map/clubmap.js',
  './js/map/clubmap.css'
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
    const tilePrefix = typeof self.GOLFERO_TILE_CACHE_PREFIX === 'string' ? self.GOLFERO_TILE_CACHE_PREFIX : null;
    const maplibCache = typeof self.GOLFERO_MAPLIB_CACHE === 'string' ? self.GOLFERO_MAPLIB_CACHE : null;
    const holesCache = typeof self.GOLFERO_HOLES_CACHE === 'string' ? self.GOLFERO_HOLES_CACHE : null;
    const worldCache = typeof self.GOLFERO_WORLD3D_CACHE === 'string' ? self.GOLFERO_WORLD3D_CACHE : null;
    const keep = k =>
      k === VERSION ||
      (tilePrefix && k.indexOf(tilePrefix) === 0) || // viewed map tiles survive app updates
      (maplibCache && k === maplibCache) ||          // current MapLibre build (older ones are deleted)
      (holesCache && k === holesCache) ||            // current club drawings (older ones are deleted)
      (worldCache && k === worldCache);              // current 3D world files
    await Promise.all(keys.filter(k => !keep(k)).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

// Page asks (once per session, after the first club map opened) to cache all hole drawings.
self.addEventListener('message', event => {
  try {
    if (event.data === 'golfero-prefetch-holes' && typeof self.golferoPrefetchHoles === 'function') {
      event.waitUntil(Promise.resolve(self.golferoPrefetchHoles()).catch(() => {}));
    }
    if (event.data === 'golfero-prefetch-world3d' && typeof self.golferoPrefetchWorld3d === 'function') {
      event.waitUntil(Promise.resolve(self.golferoPrefetchWorld3d()).catch(() => {}));
    }
  } catch (e) { /* ignore */ }
});

self.addEventListener('fetch', event => {
  // Course map first: club drawings, satellite tiles and MapLibre files (each returns true when handled).
  try {
    if (typeof self.golferoHandleHoleFetch === 'function' && self.golferoHandleHoleFetch(event)) return;
    if (typeof self.golferoHandleWorld3dFetch === 'function' && self.golferoHandleWorld3dFetch(event)) return;
    if (typeof self.golferoHandleTileFetch === 'function' && self.golferoHandleTileFetch(event)) return;
    if (typeof self.golferoHandleMapAssetFetch === 'function' && self.golferoHandleMapAssetFetch(event)) return;
  } catch (e) { /* fall through to normal handling */ }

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
