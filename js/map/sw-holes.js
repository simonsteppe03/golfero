/* sw-holes.js — service-worker helpers for the club drawings (img/holes/hole-N.webp|json), classic script.
 *
 * Use in sw.js (classic service worker), next to sw-tiles.js:
 *
 *   importScripts('./js/map/sw-holes.js');              // path relative to sw.js
 *
 *   self.addEventListener('fetch', (event) => {
 *     if (self.golferoHandleHoleFetch(event)) return;   // img/holes/* (cache-first, runtime)
 *     ...
 *   });
 *   self.addEventListener('message', (event) => {
 *     if (event.data === 'golfero-prefetch-holes') event.waitUntil(self.golferoPrefetchHoles());
 *   });
 *   // activate: KEEP self.GOLFERO_HOLES_CACHE; delete older 'golfero-holes-*' caches.
 *
 * Page side, after the first club map opened (e.g. in the score screen):
 *   navigator.serviceWorker?.controller?.postMessage('golfero-prefetch-holes');
 *
 * Strategy:
 *  - NOT precached (only Cleydael rounds need them; 18 x ~300 KB ≈ 5-6 MB).
 *  - cache-first for img/holes/*: a hole seen once works without reception on the course.
 *  - golferoPrefetchHoles(): background fetch of hole-1..18 (json + webp) that are not cached yet,
 *    sequentially; missing holes (404) are skipped silently and retried on a later call.
 *  - Bump HOLES_VERSION when the drawings change (new cache name => fresh copies).
 */
(function () {
  'use strict';
  var HOLES_VERSION = 'v1';
  var HOLES_CACHE = 'golfero-holes-' + HOLES_VERSION;
  var HOLE_COUNT = 18;
  var BASE = new URL('img/holes/', self.location.href).href; // sw.js lives in the app root => <root>/img/holes/
  var prefetching = null;

  function isHoleRequest(request) {
    if (request.method !== 'GET') return false;
    var u = new URL(request.url);
    return u.origin === self.location.origin && /\/img\/holes\/hole-\d+\.(webp|json)$/.test(u.pathname);
  }

  async function holeCacheFirst(request) {
    var cache = await caches.open(HOLES_CACHE);
    var hit = await cache.match(request, { ignoreSearch: true });
    if (hit) return hit;
    var res = await fetch(request);
    if (res.ok) cache.put(request, res.clone()).catch(function () {});
    return res; // a 404 is passed through (the page then shows "Tekening niet beschikbaar")
  }

  /** Returns true when the request was handled (the caller should then return). */
  self.golferoHandleHoleFetch = function (event) {
    if (!isHoleRequest(event.request)) return false;
    event.respondWith(holeCacheFirst(event.request));
    return true;
  };

  /** Fetch all hole drawings not yet cached (one at a time). Resolves to { cached, fetched, missing }. */
  self.golferoPrefetchHoles = function () {
    if (prefetching) return prefetching;
    prefetching = (async function () {
      var cache = await caches.open(HOLES_CACHE), r = { cached: 0, fetched: 0, missing: 0 };
      for (var n = 1; n <= HOLE_COUNT; n++) {
        var files = ['hole-' + n + '.json', 'hole-' + n + '.webp'];
        for (var i = 0; i < files.length; i++) {
          var url = BASE + files[i];
          if (await cache.match(url)) { r.cached++; continue; }
          try {
            var res = await fetch(url, { cache: 'no-cache' });
            if (res.ok) { await cache.put(url, res); r.fetched++; } else { r.missing++; }
          } catch (e) { r.missing++; }
        }
      }
      return r;
    })().finally(function () { prefetching = null; });
    return prefetching;
  };

  self.GOLFERO_HOLES_CACHE = HOLES_CACHE;
  self.__golferoHoleInternals = { isHoleRequest: isHoleRequest, base: BASE }; // tests only
})();
