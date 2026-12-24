/* sw-world3d.js — service-worker helpers for the 3D world (world3d/*), classic script.
 *
 * In sw.js:  importScripts('./js/map/sw-world3d.js');
 *   fetch:    if (self.golferoHandleWorld3dFetch(event)) return;   // world3d/* cache-first (runtime)
 *   message:  'golfero-prefetch-world3d' -> event.waitUntil(self.golferoPrefetchWorld3d())
 *   activate: keep self.GOLFERO_WORLD3D_CACHE
 *
 * NOT precached (several MB). The page asks for the prefetch only after the first time 3D was opened,
 * and not on mobile data when the browser can tell. The prefetch reads world3d/files.json
 * (list of relative paths, written when the world files are copied in) and fetches what is missing.
 * Bump WORLD3D_VERSION when the world files change.
 */
(function () {
  'use strict';
  var WORLD3D_VERSION = 'v4';
  var CACHE = 'golfero-world3d-' + WORLD3D_VERSION;
  var BASE = new URL('world3d/', self.location.href).href;
  var running = null;

  function isWorldRequest(request) {
    if (request.method !== 'GET') return false;
    return request.url.indexOf(BASE) === 0;
  }
  async function cacheFirst(request) {
    var cache = await caches.open(CACHE);
    var key = request.url.split('?')[0].split('#')[0];
    var hit = await cache.match(key);
    if (hit) return hit;
    // 'no-cache': revalidate with the server so an old copy from the browser's HTTP cache
    // (GitHub Pages: max-age=600) never ends up in a freshly versioned cache.
    var res = await fetch(key, { cache: 'no-cache', credentials: 'same-origin' });
    if (res.ok && res.type === 'basic') cache.put(key, res.clone()).catch(function () {});
    return res;
  }
  self.golferoHandleWorld3dFetch = function (event) {
    if (!isWorldRequest(event.request)) return false;
    event.respondWith(cacheFirst(event.request));
    return true;
  };
  self.golferoPrefetchWorld3d = function () {
    if (running) return running;
    running = (async function () {
      var cache = await caches.open(CACHE), r = { cached: 0, fetched: 0, failed: 0 };
      var list = [];
      try { list = await (await fetch(BASE + 'files.json', { cache: 'no-cache' })).json(); } catch (e) { return r; }
      // Phones use the half-res ground (ground-m/) and webp; skip full-res tiles and jpg fallbacks
      // (those are still cached on demand when a device actually requests them).
      list = list.filter(function (p) { return !/\.jpg$/i.test(p) && p.indexOf('ground/') !== 0; });
      for (var i = 0; i < list.length; i++) {
        var url = BASE + list[i];
        if (await cache.match(url)) { r.cached++; continue; }
        try { var res = await fetch(url, { cache: 'no-cache' }); if (res.ok) { await cache.put(url, res); r.fetched++; } else r.failed++; } catch (e) { r.failed++; }
      }
      return r;
    })().finally(function () { running = null; });
    return running;
  };
  self.GOLFERO_WORLD3D_CACHE = CACHE;
})();
