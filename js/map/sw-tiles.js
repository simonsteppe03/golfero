/* sw-tiles.js — service-worker helpers for the Golfero course map (classic script).
 *
 * Use in sw.js (classic service worker):
 *
 *   importScripts('./js/map/sw-tiles.js');            // path relative to sw.js
 *
 *   self.addEventListener('fetch', (event) => {
 *     if (self.golferoHandleTileFetch(event)) return;      // satellite tiles (runtime cache, 30 d, 2400 tiles)
 *     if (self.golferoHandleMapAssetFetch(event)) return;  // vendor/maplibre/* (lazy, cache-first)
 *     ...existing app-shell handling...
 *   });
 *
 *   self.addEventListener('activate', (event) => {
 *     // when deleting old app caches, KEEP these:
 *     //   names starting with self.GOLFERO_TILE_CACHE_PREFIX   (tiles survive app updates)
 *     //   self.GOLFERO_MAPLIB_CACHE                             (current MapLibre build)
 *     // and delete older 'golfero-maplibre-*' caches.
 *   });
 *
 * Tiles (client decision "Bekeken stukken onthouden", 30 days, ~30 MB):
 *  - only tiles the map actually requested are stored; no bulk prefetch;
 *  - cache-first, so holes seen before also work without reception on the course;
 *  - cap by count: 2400 tiles (Esri tiles here are ~9-13 KB -> roughly 25-30 MB);
 *  - LRU-ish eviction: oldest-inserted first; a tile still in use is re-inserted (moved to the back)
 *    at most once per 3 days;
 *  - entries older than 30 days are refetched when online (stale copy is used when offline).
 *
 * MapLibre vendor files (vendor/maplibre/maplibre-gl.js|css, ~1 MB / 270 KB gzip):
 *  - NOT in the precache list (only Cleydael rounds need them); cached on first use, cache-first.
 *  - Cache name carries the MapLibre version: bump GOLFERO_MAPLIB_VERSION when the vendor files change.
 *  - The small js/map/* files (coursemap.js/.css, cleydael-geo.js ~60 KB together) can simply be
 *    added to the app's normal precache list.
 */
(function () {
  'use strict';
  var TILE_CACHE_PREFIX = 'golfero-tiles';
  var TILE_CACHE = TILE_CACHE_PREFIX + '-v1';
  var TILE_MAX_ENTRIES = 2400;
  var TILE_TOUCH_MS = 3 * 24 * 3600 * 1000;
  var TILE_MAX_AGE_MS = 30 * 24 * 3600 * 1000;
  var TILE_TRIM_EVERY = 40;
  var MAPLIB_VERSION = '5.24.2';
  var MAPLIB_CACHE = 'golfero-maplibre-' + MAPLIB_VERSION;
  var putsSinceTrim = 0;

  function isTileRequest(request) {
    if (request.method !== 'GET') return false;
    var u = new URL(request.url);
    return u.hostname === 'server.arcgisonline.com' && u.pathname.indexOf('/World_Imagery/MapServer/tile/') !== -1;
  }

  function isMapAssetRequest(request) {
    if (request.method !== 'GET') return false;
    var u = new URL(request.url);
    return u.origin === self.location.origin && u.pathname.indexOf('/vendor/maplibre/') !== -1;
  }

  async function stampAndPut(cache, key, response) {
    var body = await response.blob();
    var headers = new Headers(response.headers);
    headers.set('x-golfero-stored', String(Date.now()));
    await cache.delete(key); // delete + put => moves to the end of keys() order
    await cache.put(key, new Response(body, { status: 200, statusText: 'OK', headers: headers }));
  }

  async function maybeTrim() {
    if (++putsSinceTrim < TILE_TRIM_EVERY) return;
    putsSinceTrim = 0;
    var cache = await caches.open(TILE_CACHE);
    var keys = await cache.keys(); // insertion order: oldest first
    for (var i = 0; i < keys.length - TILE_MAX_ENTRIES; i++) await cache.delete(keys[i]);
  }

  async function tileFromCacheOrNetwork(request) {
    var cache = await caches.open(TILE_CACHE);
    var key = request.url; // url only: ignore header differences
    var hit = await cache.match(key);
    var age = hit ? Date.now() - Number(hit.headers.get('x-golfero-stored') || 0) : Infinity;
    if (hit && age < TILE_MAX_AGE_MS) {
      if (age > TILE_TOUCH_MS) stampAndPut(cache, key, hit.clone()).catch(function () {});
      return hit;
    }
    try {
      var res = await fetch(request);
      if (res.ok && (res.headers.get('content-type') || '').indexOf('image/') === 0) {
        stampAndPut(cache, key, res.clone()).then(maybeTrim).catch(function () {});
      }
      return res;
    } catch (err) {
      if (hit) return hit;     // stale copy beats nothing on the course
      return Response.error(); // the map then shows "Kaart heeft internet nodig"
    }
  }

  async function mapAssetCacheFirst(request) {
    var cache = await caches.open(MAPLIB_CACHE);
    var hit = await cache.match(request, { ignoreSearch: true });
    if (hit) return hit;
    var res = await fetch(request);
    if (res.ok) cache.put(request, res.clone()).catch(function () {});
    return res;
  }

  /** Returns true when the request was handled (the caller should then return). */
  self.golferoHandleTileFetch = function (event) {
    if (!isTileRequest(event.request)) return false;
    event.respondWith(tileFromCacheOrNetwork(event.request));
    return true;
  };
  /** Returns true when the request was handled (the caller should then return). */
  self.golferoHandleMapAssetFetch = function (event) {
    if (!isMapAssetRequest(event.request)) return false;
    event.respondWith(mapAssetCacheFirst(event.request));
    return true;
  };
  /** Optional: clear all cached tiles (e.g. from a settings screen via postMessage). */
  self.golferoClearTiles = function () { return caches.delete(TILE_CACHE); };

  self.GOLFERO_TILE_CACHE_PREFIX = TILE_CACHE_PREFIX;
  self.GOLFERO_TILE_CACHE = TILE_CACHE;
  self.GOLFERO_MAPLIB_CACHE = MAPLIB_CACHE;
  // for tests only
  self.__golferoTileInternals = { isTileRequest: isTileRequest, isMapAssetRequest: isMapAssetRequest, tileFromCacheOrNetwork: tileFromCacheOrNetwork };
})();
