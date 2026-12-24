// coursemap.js — tilted satellite map of one hole, for Golfero's score screen (Cleydael only).
// Plain ES module, no build step. MapLibre GL JS (BSD-3) is loaded lazily from ../../vendor/maplibre/.
//
//   import { createCourseMap } from './map/coursemap.js';
//   import { CLEYDAEL_GEO } from './map/cleydael-geo.js';
//   const cm = await createCourseMap(fullScreenEl, { geo: CLEYDAEL_GEO, hole: 7, gps: true,
//                                                    scorecard: course.holes, onBack: close });
//   cm.showHole(8);     // the app drives the hole
//   cm.destroy();       // on close: stops GPS, removes map, markers, listeners and DOM
//
// Geo coordinates are [lon, lat]. Distances are metres (rounded).

const HERE = new URL('.', import.meta.url);
const DEFAULT_VENDOR = new URL('../../vendor/maplibre/', import.meta.url);
const ESRI_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const ATTRIBUTION = 'Esri, Maxar, Earthstar Geographics · © OpenStreetMap-bijdragers';
const TEE_FALLBACK = ['yellow', 'white', 'onbekend', 'blue', 'black', 'red', 'orange'];
const TEE_COLORS = { yellow: '#F2C230', white: '#FFFFFF', black: '#1A1A1A', blue: '#2F6FD6', red: '#D23B2F', orange: '#EE8A2A', onbekend: '#B8B8B8' };
const POOR_ACCURACY_M = 30;
const DASH = '—';
const R = 6371008.8;
const rad = (d) => d * Math.PI / 180;

// ---------- geometry ----------
export function distance(a, b) { // a, b: [lon, lat] -> metres
  const dLat = rad(b[1] - a[1]), dLon = rad(b[0] - a[0]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}
export function bearing(a, b) {
  const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
  const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
function toXY(p, o) { return [rad(p[0] - o[0]) * R * Math.cos(rad(o[1])), rad(p[1] - o[1]) * R]; }
function fromXY(q, o) { return [o[0] + q[0] / (R * Math.cos(rad(o[1]))) * 180 / Math.PI, o[1] + q[1] / R * 180 / Math.PI]; }
function lerpLL(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
function circlePolygon(c, radius, n = 48) {
  const ring = [];
  for (let i = 0; i <= n; i++) { const a = 2 * Math.PI * i / n; ring.push(fromXY([Math.cos(a) * radius, Math.sin(a) * radius], c)); }
  return ring;
}
/** Front/back of the green along the line player -> green centre; null if not computable. */
function lineThroughPolygon(o, t, poly) {
  const T = toXY(t, o), L = Math.hypot(T[0], T[1]); if (!L) return null;
  const d = [T[0] / L, T[1] / L], hits = [];
  for (let i = 0; i < poly.length - 1; i++) {
    const [x0, y0] = toXY(poly[i], o), [x1, y1] = toXY(poly[i + 1], o);
    const ex = x1 - x0, ey = y1 - y0, den = d[0] * ey - d[1] * ex;
    if (Math.abs(den) < 1e-12) continue;
    const s = (x0 * ey - y0 * ex) / den, u = (x0 * d[1] - y0 * d[0]) / den;
    if (u >= 0 && u <= 1) hits.push(s);
  }
  if (hits.length < 2) return null;
  const sMin = Math.min(...hits), sMax = Math.max(...hits);
  if (sMin < 0) return null; // standing on the green: fall back to the static front/back
  return [fromXY([d[0] * sMin, d[1] * sMin], o), fromXY([d[0] * sMax, d[1] * sMax], o)];
}
/** Point `meters` along a polyline, offset `lateral` metres to the right (negative = left). */
export function pointAlong(line, meters, lateral = 0) {
  let acc = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const seg = distance(line[i], line[i + 1]);
    if (acc + seg >= meters || i === line.length - 2) {
      const t = seg ? Math.max(0, Math.min(1, (meters - acc) / seg)) : 0;
      const p = lerpLL(line[i], line[i + 1], t);
      if (!lateral) return p;
      const [dx, dy] = toXY(line[i + 1], line[i]), L = Math.hypot(dx, dy) || 1;
      return fromXY([dy / L * lateral, -dx / L * lateral], p);
    }
    acc += seg;
  }
  return line[line.length - 1];
}
function lineLength(line) { let s = 0; for (let i = 0; i < line.length - 1; i++) s += distance(line[i], line[i + 1]); return s; }
const easeInOut = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const angleLerp = (a, b, t) => a + ((((b - a) % 360) + 540) % 360 - 180) * t;

// ---------- loading ----------
let mlPromise = null;
const cssLoads = new Map();
/** Add a stylesheet once; resolves when loaded (or failed — never rejects). */
function addCss(href) {
  if (!cssLoads.has(href)) {
    cssLoads.set(href, new Promise((resolve) => {
      if (document.querySelector(`link[href="${href}"]`)) return resolve();
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href;
      l.onload = l.onerror = () => resolve();
      document.head.appendChild(l);
    }));
  }
  return cssLoads.get(href);
}
/** Lazily load the vendored MapLibre build (script + css) once. Resolves to the maplibregl namespace. */
export function loadMapLibre(vendorBase = DEFAULT_VENDOR) {
  const css = addCss(new URL('maplibre-gl.css', vendorBase).href);
  if (globalThis.maplibregl) return css.then(() => globalThis.maplibregl);
  if (!mlPromise) {
    mlPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = new URL('maplibre-gl.js', vendorBase).href;
      s.onload = () => globalThis.maplibregl ? resolve(globalThis.maplibregl) : reject(new Error('maplibregl ontbreekt'));
      s.onerror = () => { mlPromise = null; s.remove(); reject(new Error('MapLibre kon niet laden')); };
      document.head.appendChild(s);
    });
  }
  return Promise.all([mlPromise, css]).then(([m]) => m);
}
export function webglSupported() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch { return false; }
}

// ---------- main ----------
const DEFAULTS = {
  geo: null,             // CLEYDAEL_GEO
  hole: 1,               // hole number 1..18
  tee: 'yellow',         // tee the player plays (marker colour; fallback when no scorecard match)
  scorecard: null,       // [{ n, par, length }] — official par/length for the title and tee choice
  gps: true,             // watchPosition while open; stopped in destroy() and while the page is hidden
  pitch: 56,
  padding: { top: 0, bottom: 0, left: 30, right: 30 }, // extra px kept free (overlay is measured)
  tiles: ESRI_URL,
  vendorBase: DEFAULT_VENDOR,
  onBack: null,          // () => void — shows the "Terug" button when given
  onDistances: null,     // (DistanceInfo) => void, see getDistances()
  onGpsError: null,      // (GeolocationPositionError) => void
  onDrawing: null,       // () => void — shows the "Tekening" pill (bottom-left) when given (Golfero)
};

const ICON_FLY = '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 6.3v7.4l6-3.7z" fill="currentColor"/></svg>';
const ICON_DRAWING = '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="3.5" width="15" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="m4.5 14 4-4.5 3 3 2-2 2.5 3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>';
const ICON_HOLE = '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="6.5" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="10" cy="10" r="2.3" fill="currentColor"/></svg>';

/**
 * @returns {Promise<CourseMap>} resolves once the map is shown (or immediately with a friendly
 * message when WebGL/MapLibre is unavailable — distances keep working in that case).
 */
export async function createCourseMap(container, options = {}) {
  const given = Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined));
  const o = { ...DEFAULTS, ...given, padding: { ...DEFAULTS.padding, ...(given.padding || {}) } };
  const geo = o.geo;
  if (!geo?.holes?.length) throw new Error('createCourseMap: geo.holes ontbreekt');
  const ownCss = addCss(new URL('coursemap.css', HERE).href);
  const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  const root = document.createElement('div'); root.className = 'cm-root';
  root.innerHTML = `
    <div class="cm-map"></div>
    <div class="cm-top">
      <div class="cm-bar">
        <button type="button" class="cm-back" hidden><svg width="13" height="22" viewBox="0 0 13 22" aria-hidden="true"><path d="M11 2 2 11l9 9" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>Terug</button>
        <div class="cm-title"></div>
      </div>
      <div class="cm-dist">
        <div class="cm-d cm-dfront"><span class="cm-l">Voor</span><span class="cm-v">${DASH}</span></div>
        <div class="cm-d cm-dcenter"><span class="cm-l">Hole</span><span class="cm-v">${DASH}</span></div>
        <div class="cm-d cm-dback"><span class="cm-l">Achter</span><span class="cm-v">${DASH}</span></div>
      </div>
      <div class="cm-origin"></div>
      <div class="cm-net" role="status" hidden><b>Kaart heeft internet nodig</b><span>De afstanden werken wel.</span></div>
    </div>
    <div class="cm-msg" role="status" hidden></div>
    <div class="cm-actions" hidden>
      <button type="button" class="cm-pill cm-fly">${ICON_FLY}Vlucht</button>
      <button type="button" class="cm-pill cm-recenter" hidden>${ICON_HOLE}Hole tonen</button>
    </div>
    <div class="cm-drawing-wrap" hidden><button type="button" class="cm-pill cm-drawing">${ICON_DRAWING}Tekening</button></div>
    <div class="cm-skip" hidden>Tik om over te slaan</div>
    <div class="cm-attrib">${ATTRIBUTION}</div>`;
  container.appendChild(root);
  const $ = (s) => root.querySelector(s);
  const mapEl = $('.cm-map'), msg = $('.cm-msg');

  let destroyed = false, loaded = false, map = null, ml = null, watchId = null;
  let holeIdx = Math.max(0, Math.min(geo.holes.length - 1, (o.hole | 0) - 1));
  let player = null, gpsStatus = 'searching', fly = null, netDown = false, userMoved = false;
  const markers = {};
  const cleanups = [];
  const on = (target, ev, fn, opt) => { target.addEventListener(ev, fn, opt); cleanups.push(() => target.removeEventListener(ev, fn, opt)); };

  if (o.onBack) { const b = $('.cm-back'); b.hidden = false; on(b, 'click', () => o.onBack()); }
  // Golfero: way back to the club drawing. Outside .cm-actions so it also shows without WebGL/offline.
  if (o.onDrawing) { root.classList.add('cm-has-drawing'); $('.cm-drawing-wrap').hidden = false; on($('.cm-drawing'), 'click', () => o.onDrawing()); }

  function showMessage(title, sub) {
    msg.innerHTML = `<strong>${title}</strong>${sub ? `<span>${sub}</span>` : ''}`;
    msg.hidden = false;
  }

  const api = {
    get map() { return map; },
    get hole() { return holeIdx + 1; },
    get ready() { return loaded && !destroyed; },
    showHole, setPlayerPosition, setGpsStatus, flyover, cancelFlyover, showDefaultView, getDistances, destroy,
  };

  // ---- hole model ----
  const H = () => geo.holes[holeIdx];
  const card = (h) => o.scorecard?.find((c) => c.n === h.n) || null;
  /** Line of play from a tee position via the doglegs to the green centre. */
  function pathFrom(h, pos) {
    const g = h.green.center, path = [pos];
    for (const p of h.line.slice(1, -1)) if (distance(p, g) < distance(pos, g) - 10) path.push(p);
    path.push(g);
    return path;
  }
  const teeCache = new Map();
  function teeOf(h) {
    const key = `${h.n}|${o.tee}`;
    if (teeCache.has(key)) return teeCache.get(key);
    let t = null;
    // With a scorecard: take the OSM tee box whose playing length best matches the card
    // (OSM colour tags are unreliable at Cleydael).
    const want = card(h)?.length;
    if (want) {
      let best = Infinity;
      for (const pos of Object.values(h.tees || {})) {
        const diff = Math.abs(lineLength(pathFrom(h, pos)) - want);
        if (diff < best) { best = diff; t = { color: o.tee, pos }; }
      }
      if (best > 25) t = null;
    }
    if (!t) for (const c of [o.tee, ...TEE_FALLBACK]) if (h.tees?.[c]) { t = { color: c, pos: h.tees[c] }; break; }
    t ||= { color: null, pos: h.line[0] };
    teeCache.set(key, t);
    return t;
  }
  const playPath = (h) => pathFrom(h, teeOf(h).pos);
  /** The player counts as "at this hole" when not farther from the green than the tee (+ 60 m). */
  const atHole = () => !!player && distance([player.lon, player.lat], H().green.center) <= lineLength(playPath(H())) + 60;

  /**
   * DistanceInfo: { state, front, center, back, accuracy }
   *  state: 'ok' | 'far' (not at this hole) | 'searching' (no fix yet) | 'denied' (no permission)
   *  front/center/back: metres, or null unless state === 'ok'
   */
  function getDistances() {
    const h = H();
    if (!player) return { state: gpsStatus === 'denied' ? 'denied' : 'searching', front: null, center: null, back: null, accuracy: null };
    const p = [player.lon, player.lat], accuracy = Math.round(player.accuracy || 0);
    if (!atHole()) return { state: 'far', front: null, center: null, back: null, accuracy };
    let front = h.green.front, back = h.green.back;
    const fb = lineThroughPolygon(p, h.green.center, h.green.polygon); if (fb) [front, back] = fb;
    return { state: 'ok', front: Math.round(distance(p, front)), center: Math.round(distance(p, h.green.center)), back: Math.round(distance(p, back)), accuracy };
  }
  function renderHud() {
    const h = H(), c = card(h), len = c?.length ?? Math.round(lineLength(playPath(h)));
    $('.cm-title').textContent = `Hole ${h.n} · Par ${c?.par ?? h.par} · ${len} m`;
    const d = getDistances();
    $('.cm-dfront .cm-v').textContent = d.front ?? DASH;
    $('.cm-dcenter .cm-v').textContent = d.center ?? DASH;
    $('.cm-dback .cm-v').textContent = d.back ?? DASH;
    $('.cm-origin').textContent = {
      ok: d.accuracy > POOR_ACCURACY_M ? `± ${d.accuracy} m` : 'meter vanaf jouw positie',
      far: 'Je bent niet bij deze hole',
      searching: 'Zoeken naar je positie…',
      denied: 'Geef Golfero toegang tot je locatie',
    }[d.state];
    root.classList.toggle('cm-nodist', d.state !== 'ok');
    o.onDistances?.(d);
  }

  // ---- GPS (independent of the map, so distances also work without WebGL) ----
  function startGps() {
    if (!o.gps || watchId !== null) return;
    if (!('geolocation' in navigator)) { setGpsStatus('denied'); return; }
    watchId = navigator.geolocation.watchPosition(
      (p) => setPlayerPosition({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }),
      (err) => { if (err.code === 1) setGpsStatus('denied'); o.onGpsError?.(err); },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  }
  function stopGps() { if (watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; } }
  on(document, 'visibilitychange', () => { if (document.hidden) stopGps(); else startGps(); });

  renderHud();
  startGps();

  if (!webglSupported()) {
    root.classList.add('cm-nogl');
    showMessage('Kaart kan niet getoond worden', 'Dit toestel kan de 3D-kaart niet tekenen. De afstanden werken wel.');
    return api;
  }
  try { [ml] = await Promise.all([loadMapLibre(o.vendorBase), ownCss]); } catch {
    if (destroyed) return api;
    root.classList.add('cm-nogl');
    showMessage('Kaart kon niet laden', 'Probeer opnieuw met internet. De afstanden werken wel.');
    return api;
  }
  if (destroyed) return api;

  // ---- map ----
  const empty = { type: 'FeatureCollection', features: [] };
  const fc = (features) => ({ type: 'FeatureCollection', features });
  const feat = (type, coordinates, properties = {}) => ({ type: 'Feature', properties, geometry: { type, coordinates } });
  const style = {
    version: 8,
    sources: {
      sat: { type: 'raster', tiles: [o.tiles], tileSize: 256, maxzoom: 19 },
      hole: { type: 'geojson', data: empty },
      green: { type: 'geojson', data: empty },
      hazards: { type: 'geojson', data: empty },
      acc: { type: 'geojson', data: empty },
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#3A4F36' } },
      { id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-fade-duration': 120 } },
      // schematic layers, only shown while satellite tiles are unavailable
      { id: 'water-schem', type: 'fill', source: 'hazards', filter: ['==', ['get', 'k'], 'water'], layout: { visibility: 'none' }, paint: { 'fill-color': '#5B86AD', 'fill-opacity': 0.9 } },
      { id: 'bunker-schem', type: 'fill', source: 'hazards', filter: ['==', ['get', 'k'], 'bunker'], layout: { visibility: 'none' }, paint: { 'fill-color': '#E8DAB2', 'fill-opacity': 0.95 } },
      { id: 'green-schem', type: 'fill', source: 'green', layout: { visibility: 'none' }, paint: { 'fill-color': '#79AE60', 'fill-opacity': 1 } },
      { id: 'green-edge', type: 'line', source: 'green', paint: { 'line-color': '#F6F2E9', 'line-width': 1.5, 'line-opacity': 0.6 } },
      { id: 'acc-fill', type: 'fill', source: 'acc', paint: { 'fill-color': '#2F80ED', 'fill-opacity': 0.18 } },
      { id: 'acc-line', type: 'line', source: 'acc', paint: { 'line-color': '#8DB8F5', 'line-width': 1.2, 'line-opacity': 0.8 } },
      { id: 'hole-casing', type: 'line', source: 'hole', filter: ['==', ['geometry-type'], 'LineString'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#161C2C', 'line-width': 7, 'line-opacity': 0.3, 'line-blur': 2 } },
      { id: 'hole-line', type: 'line', source: 'hole', filter: ['==', ['geometry-type'], 'LineString'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#F6F2E9', 'line-width': 3.2, 'line-opacity': 0.95 } },
      { id: 'hole-dots', type: 'circle', source: 'hole', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5.5, 'circle-color': '#F6F2E9', 'circle-stroke-color': '#1C2B4B', 'circle-stroke-width': 2.2, 'circle-pitch-alignment': 'viewport' } },
    ],
  };
  try {
    map = new ml.Map({
      container: mapEl, style, center: H().green.center, zoom: 16, pitch: o.pitch, bearing: 0,
      maxPitch: 70, attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false,
      fadeDuration: 0, renderWorldCopies: false, maxTileCacheSize: 80, refreshExpiredTiles: false,
      pixelRatio: Math.min(devicePixelRatio || 1, 2), antialias: false,
    });
  } catch {
    map = null; root.classList.add('cm-nogl');
    showMessage('Kaart kan niet getoond worden', 'De 3D-kaart startte niet. De afstanden werken wel.');
    return api;
  }
  map.touchZoomRotate.disableRotation(); // pan + pinch-zoom only; no rotate / pitch gestures
  map.keyboard.disableRotation?.();

  // ---- tile health / offline ----
  let tileFails = 0, lastFail = 0, failLoad = null;
  function setNet(down) {
    if (down === netDown || !map) return;
    if (!loaded) { map.once('load', () => setTimeout(() => setNet(down))); return; }
    netDown = down;
    for (const id of ['water-schem', 'bunker-schem', 'green-schem']) map.setLayoutProperty(id, 'visibility', down ? 'visible' : 'none');
    $('.cm-net').hidden = !down;
    root.classList.toggle('cm-offline', down);
    if (!fly && !userMoved) frame(true); // card height changed
  }
  map.on('error', (e) => {
    const m = String(e?.error?.message || e?.error || '');
    if (e.sourceId === 'sat' || e.tile || /AJAXError|Failed to fetch|NetworkError|Load failed|ERR_/i.test(m)) {
      lastFail = Date.now();
      if (++tileFails >= 2 || !navigator.onLine) setNet(true);
    } else {
      console.warn('[coursemap]', e?.error || e);
      if (!loaded) failLoad?.(); // e.g. invalid style: don't hang, show the fallback
    }
  });
  map.on('sourcedata', (e) => {
    // hide the notice only after 5 s without failures (avoids flapping when part of the area is cached)
    if (e.sourceId === 'sat' && e.tile && e.tile.state === 'loaded') { tileFails = 0; if (Date.now() - lastFail > 5000) setNet(false); }
  });
  on(window, 'offline', () => setNet(true));
  on(window, 'online', () => { tileFails = 0; map?.getSource('sat')?.setTiles?.([o.tiles]); });
  map.on('webglcontextlost', () => showMessage('Kaart even onderbroken', 'Sluit de kaart en open haar opnieuw.'));
  if ('ResizeObserver' in window) { const ro = new ResizeObserver(() => map?.resize()); ro.observe(root); cleanups.push(() => ro.disconnect()); }

  // ---- markers ----
  function el(cls, html) { const d = document.createElement('div'); d.className = `cm-marker ${cls}`; d.innerHTML = html; return d; }
  function setMarker(key, lngLat, make, anchor = 'center') {
    if (!lngLat) { markers[key]?.remove(); delete markers[key]; return; }
    if (!markers[key]) markers[key] = new ml.Marker({ element: make(), anchor, pitchAlignment: 'viewport', rotationAlignment: 'viewport' }).setLngLat(lngLat).addTo(map);
    else markers[key].setLngLat(lngLat);
  }
  const FLAG = `<svg width="34" height="54" viewBox="0 0 34 54" aria-hidden="true">
      <ellipse cx="5" cy="51" rx="5" ry="2.2" fill="rgba(22,28,44,.5)"/>
      <rect x="3.5" y="3" width="3" height="48" rx="1.5" fill="#F6F2E9" stroke="#161C2C" stroke-width="1"/>
      <path d="M6.4 4 L31.5 11.8 L6.4 19.6 Z" fill="#B38A3B" stroke="#161C2C" stroke-width="1.2" stroke-linejoin="round"/></svg>`;

  function renderHole() {
    const h = H(), t = teeOf(h);
    const line = pathFrom(h, t.pos); line[line.length - 1] = h.line[h.line.length - 1];
    map.getSource('hole').setData(fc([feat('LineString', line), ...line.slice(1, -1).map((p) => feat('Point', p))]));
    map.getSource('green').setData(fc([feat('Polygon', [h.green.polygon])]));
    const hz = [];
    for (const b of geo.bunkers || []) hz.push(feat('Polygon', [b], { k: 'bunker' }));
    for (const w of geo.water || []) hz.push(feat('Polygon', [w], { k: 'water' }));
    map.getSource('hazards').setData(fc(hz));
    setMarker('tee', null);
    setMarker('tee', t.pos, () => el('cm-tee', `<i style="background:${TEE_COLORS[t.color] || '#F6F2E9'}"></i>`));
    setMarker('flag', h.green.center, () => el('cm-flag', FLAG), 'bottom-left');
  }
  function renderPlayer() {
    if (!map || !loaded) return; // style not ready: showHole() renders the player after load
    if (!player) { setMarker('player', null); map.getSource('acc').setData(empty); return; }
    const p = [player.lon, player.lat];
    setMarker('player', p, () => el('cm-player', '<i></i>'));
    const acc = Math.max(0, Math.min(150, player.accuracy || 0));
    map.getSource('acc').setData(acc >= 3 ? fc([feat('Polygon', [circlePolygon(p, acc)])]) : empty);
  }

  // ---- camera: tee -> green runs "up" the screen ----
  function computeCamera() {
    const h = H(), g = h.green.center, from = teeOf(h).pos, brg = bearing(from, g);
    const behind = fromXY([-Math.sin(rad(brg)) * 12, -Math.cos(rad(brg)) * 12], from);
    const pts = [from, behind, ...h.green.polygon];
    if (atHole()) pts.push([player.lon, player.lat]); // keep the player in view
    for (const p of h.line.slice(1, -1)) if (distance(p, g) < distance(from, g)) pts.push(p);
    const W = mapEl.clientWidth, Ht = mapEl.clientHeight, r0 = root.getBoundingClientRect();
    const actions = $('.cm-actions'), bottomEl = actions.hidden ? $('.cm-attrib') : actions;
    // top of the bottom buttons (with a drawing pill, "Vlucht" sits above it, outside the actions box)
    const bottomTop = () => {
      let top = bottomEl.getBoundingClientRect().top;
      if (!actions.hidden && o.onDrawing) top = Math.min(top, $('.cm-fly').getBoundingClientRect().top);
      return top;
    };
    // keep clear of the top card (incl. safe area / offline notice) and the bottom buttons
    const pad = { ...o.padding,
      top: o.padding.top + Math.max(0, $('.cm-top').getBoundingClientRect().bottom - r0.top + 16),
      bottom: o.padding.bottom + Math.max(0, r0.bottom - bottomTop() + 16) };
    const box = { x0: pad.left, y0: pad.top, x1: W - pad.right, y1: Ht - pad.bottom };
    const saved = { center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() };
    const bbox = () => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of pts) { const q = map.project(p); x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
      const f = map.project(g); y0 = Math.min(y0, f.y - 58); x1 = Math.max(x1, f.x + 32); // flag marker
      return { x0, y0, x1, y1 };
    };
    let center = lerpLL(from, g, 0.5), zoom = 16;
    for (let iter = 0; iter < 3; iter++) {
      let lo = 13, hi = 19.5;
      for (let i = 0; i < 16; i++) {
        const z = (lo + hi) / 2;
        map.jumpTo({ center, zoom: z, bearing: brg, pitch: o.pitch });
        const b = bbox();
        if (b.x1 - b.x0 <= box.x1 - box.x0 && b.y1 - b.y0 <= box.y1 - box.y0) lo = z; else hi = z;
      }
      zoom = lo;
      map.jumpTo({ center, zoom, bearing: brg, pitch: o.pitch });
      const b = bbox();
      const c = map.unproject([W / 2 + (b.x0 + b.x1) / 2 - (box.x0 + box.x1) / 2, Ht / 2 + (b.y0 + b.y1) / 2 - (box.y0 + box.y1) / 2]);
      center = [c.lng, c.lat];
    }
    map.jumpTo(saved);
    return { center, zoom: Math.min(zoom, 18.6), bearing: brg, pitch: o.pitch };
  }
  function setUserMoved(v) { userMoved = v; $('.cm-recenter').hidden = !v; }
  function frame(animate) {
    if (!map) return;
    const cam = computeCamera();
    if (animate && !reduceMotion()) map.easeTo({ ...cam, duration: 900 }); else map.jumpTo(cam);
  }
  /** Animate back to the default hole framing and hide "Hole tonen". */
  function showDefaultView({ animate = true } = {}) { if (!map) return; endFly(false, false); setUserMoved(false); frame(animate); }

  // user gestures (they carry originalEvent; programmatic camera moves do not)
  map.on('movestart', (e) => { if (e.originalEvent && !fly) setUserMoved(true); });
  on($('.cm-recenter'), 'click', () => showDefaultView());
  on($('.cm-fly'), 'click', () => flyover());

  // ---- fly-over (only on request: "Vlucht" button) ----
  function endFly(ok, toOverview) {
    if (!fly) return;
    cancelAnimationFrame(fly.raf); clearTimeout(fly.timer);
    const done = fly.resolve; fly = null;
    root.classList.remove('cm-flying'); $('.cm-skip').hidden = true;
    if (toOverview) { setUserMoved(false); frame(true); }
    done(ok);
  }
  function cancelFlyover() { endFly(false, true); }
  // tap anywhere skips (capture phase, before MapLibre or buttons see it)
  on(root, 'pointerdown', (e) => { if (fly) { e.stopPropagation(); e.preventDefault(); cancelFlyover(); } }, { capture: true });

  /** TV-style flight tee -> green (~4 s), then back to the default view. Resolves true if it completed. */
  function flyover({ duration = 4000 } = {}) {
    if (!map || !loaded) return Promise.resolve(false);
    endFly(false, false);
    const h = H(), g = h.green.center, path = playPath(h), total = lineLength(path);
    return new Promise((resolve) => {
      fly = { resolve, raf: 0, timer: 0 };
      root.classList.add('cm-flying'); $('.cm-skip').hidden = false;
      if (reduceMotion()) { // no motion: a still view of the green, then the default view
        map.jumpTo({ center: g, zoom: 18.3, pitch: 50, bearing: bearing(path[path.length - 2], g) });
        fly.timer = setTimeout(() => endFly(true, true), 2500);
        return;
      }
      const z0 = Math.min(18, Math.max(17, 17 + (300 - total) / 400)), z1 = 18.6;
      let brg = bearing(path[0], pointAlong(path, Math.min(total, 120)));
      const t0 = performance.now();
      const step = (now) => {
        if (!fly) return;
        const k = Math.min(1, (now - t0) / duration), e = easeInOut(k), s = e * total;
        const pos = pointAlong(path, Math.min(s, total - 1)), look = pointAlong(path, Math.min(total, s + 120));
        if (distance(pos, look) > 25) brg = angleLerp(brg, bearing(pos, look), 0.12);
        map.jumpTo({ center: pointAlong(path, Math.min(total, s + 40 * (1 - e))), zoom: z0 + (z1 - z0) * e, pitch: 64 - 8 * e, bearing: brg });
        if (k < 1) fly.raf = requestAnimationFrame(step);
        else fly.timer = setTimeout(() => endFly(true, true), 900);
      };
      fly.raf = requestAnimationFrame(step);
    });
  }

  // ---- public ----
  function showHole(n, { animate = false } = {}) {
    holeIdx = Math.max(0, Math.min(geo.holes.length - 1, (n | 0) - 1));
    renderHud();
    if (!map || !loaded) return;
    endFly(false, false);
    setUserMoved(false);
    renderHole(); renderPlayer();
    frame(animate);
  }
  function setGpsStatus(s) { gpsStatus = s === 'denied' ? 'denied' : 'searching'; renderHud(); }
  function setPlayerPosition(pos) {
    player = pos && Number.isFinite(pos.lat) && Number.isFinite(pos.lon) ? { lat: pos.lat, lon: pos.lon, accuracy: pos.accuracy || 0 } : null;
    if (player) gpsStatus = 'ok';
    renderHud(); renderPlayer();
    // re-frame only when the player is at this hole but off-screen, and the user hasn't moved the map
    if (map && loaded && player && !fly && !userMoved && atHole()) {
      const q = map.project([player.lon, player.lat]), top = $('.cm-top').getBoundingClientRect().bottom - root.getBoundingClientRect().top;
      if (q.x < 20 || q.x > mapEl.clientWidth - 20 || q.y < top + 10 || q.y > mapEl.clientHeight - 90) frame(true);
    }
  }
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    stopGps();
    if (fly) { cancelAnimationFrame(fly.raf); clearTimeout(fly.timer); fly.resolve(false); fly = null; }
    cleanups.splice(0).forEach((f) => { try { f(); } catch { /* ignore */ } });
    for (const k of Object.keys(markers)) { markers[k].remove(); delete markers[k]; }
    try { map?.remove(); } catch { /* ignore */ }
    map = null;
    root.remove();
  }

  const ok = await new Promise((res) => { cleanups.push(() => res(false)); failLoad = () => res(false); if (map.loaded()) res(true); else map.once('load', () => res(true)); });
  failLoad = null;
  if (destroyed) return api;
  if (!ok) {
    try { map.remove(); } catch { /* ignore */ }
    map = null; root.classList.add('cm-nogl');
    showMessage('Kaart kan niet getoond worden', 'De afstanden werken wel.');
    return api;
  }
  loaded = true;
  $('.cm-actions').hidden = false;
  showHole(holeIdx + 1);
  return api;
}

/** Test helper: point `meters` along the hole line, `lateral` metres right of it. */
export function pointAlongHole(hole, meters, lateral = 0) { return pointAlong(hole.line, meters, lateral); }
