// clubmap.js — one hole on Golfclub Cleydael's own drawing (with permission), for Golfero's score screen.
// Plain ES module, no build step, no WebGL. The drawing is only the picture: all distances come from
// OpenStreetMap geometry (cleydael-geo.js), with the same logic as coursemap.js.
//
//   import { createClubMap } from './map/clubmap.js';
//   const cm = await createClubMap(fullScreenEl, { hole: 7, scorecard: course.holes, gps: true,
//                                                  onBack: close, onSatellite: () => switchToSatellite() });
//   cm.showHole(8);   // the app drives the hole
//   cm.destroy();     // stops GPS, removes listeners and DOM
//
// Assets: ../../img/holes/hole-N.webp + hole-N.json (relative to this file). Any subset may exist;
// a missing or invalid drawing shows "Tekening niet beschikbaar" and the distances keep working.
// hole-N.json: { hole, width, height, toLatLon: [t0..t5], ... } with
//   lat = t0*x + t1*y + t2 ;  lon = t3*x + t4*y + t5     (x,y = px in hole-N.webp, y down)
// (the inverse is computed here; a [lon,lat]-ordered array is detected and accepted as well).

import { CLEYDAEL_GEO } from './cleydael-geo.js';

const HERE = new URL('.', import.meta.url);
const HOLES = new URL('../../img/holes/', import.meta.url);
const TEE_FALLBACK = ['yellow', 'white', 'onbekend', 'blue', 'black', 'red', 'orange'];
const POOR_ACCURACY_M = 30;
const MIN_ZOOM = 0.6;   // relative to the default whole-hole view
const TILT_DEG = 50;    // drawing plane tilt (0 = flat, top-down)
const MAX_ZOOM = 6;
const DASH = '—';
const R = 6371008.8;
const rad = (d) => d * Math.PI / 180;
// plausibility box for drawing transforms (Cleydael)
const BOX = { lat: [51.12, 51.16], lon: [4.33, 4.39] };

// ---------- geometry (same as coursemap.js) ----------
export function distance(a, b) { // [lon, lat] -> metres
  const dLat = rad(b[1] - a[1]), dLon = rad(b[0] - a[0]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}
function toXY(p, o) { return [rad(p[0] - o[0]) * R * Math.cos(rad(o[1])), rad(p[1] - o[1]) * R]; }
function fromXY(q, o) { return [o[0] + q[0] / (R * Math.cos(rad(o[1]))) * 180 / Math.PI, o[1] + q[1] / R * 180 / Math.PI]; }
function lerpLL(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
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
  if (sMin < 0) return null;
  return [fromXY([d[0] * sMin, d[1] * sMin], o), fromXY([d[0] * sMax, d[1] * sMax], o)];
}
/** Point `meters` along a polyline, `lateral` metres to the right (negative = left). */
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

// ---------- drawing transform ----------
const inBox = (lat, lon) => lat > BOX.lat[0] && lat < BOX.lat[1] && lon > BOX.lon[0] && lon < BOX.lon[1];
/** Build { toLL([x,y]) -> [lon,lat], toPx([lon,lat]) -> [x,y], mPerPx } from hole-N.json, or null if unusable. */
export function drawingTransform(meta) {
  const W = +meta?.width, H = +meta?.height, t = meta?.toLatLon;
  if (!(W > 0 && H > 0) || !Array.isArray(t) || t.length !== 6 || !t.every(Number.isFinite)) return null;
  let [a, b, c, d, e, f] = t; // lat = a x + b y + c ; lon = d x + e y + f
  const corner = (x, y) => [a * x + b * y + c, d * x + e * y + f];
  const ok = () => [[0, 0], [W, 0], [0, H], [W, H]].every(([x, y]) => inBox(...corner(x, y)));
  if (!ok()) { [a, b, c, d, e, f] = [d, e, f, a, b, c]; if (!ok()) return null; } // [lon..., lat...] order
  const det = a * e - b * d; if (!det) return null;
  const toLL = ([x, y]) => [d * x + e * y + f, a * x + b * y + c];
  const toPx = ([lon, lat]) => { const p = lat - c, q = lon - f; return [(p * e - b * q) / det, (a * q - d * p) / det]; };
  const p0 = toLL([0, 0]), mPerPx = distance(p0, toLL([100, 0])) / 100;
  return { width: W, height: H, toLL, toPx, mPerPx };
}

// ---------- css ----------
const cssLoads = new Map();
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

const DEFAULTS = {
  geo: CLEYDAEL_GEO,
  hole: 1,
  tee: 'yellow',
  scorecard: null,     // [{ n, par, length }]
  gps: true,
  holesBase: HOLES,    // where hole-N.webp/json live
  onBack: null,
  onSatellite: null,   // () => void — shows the "Satelliet" pill when given
  onDistances: null,   // (DistanceInfo) => void
  onGpsError: null,
};

const ICON_HOLE = '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="6.5" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="10" cy="10" r="2.3" fill="currentColor"/></svg>';
const ICON_SAT = '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5 17.5 6.5 10 10.5 2.5 6.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="m2.5 10 7.5 4 7.5-4M2.5 13.5l7.5 4 7.5-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';

/**
 * @returns {Promise<ClubMap>} resolves once the first drawing is shown (or its "niet beschikbaar" message).
 */
export async function createClubMap(container, options = {}) {
  const given = Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined));
  const o = { ...DEFAULTS, ...given };
  const geo = o.geo;
  if (!geo?.holes?.length) throw new Error('createClubMap: geo.holes ontbreekt');
  const ownCss = addCss(new URL('clubmap.css', HERE).href);
  const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  const root = document.createElement('div'); root.className = 'clm-root';
  root.innerHTML = `
    <div class="clm-view">
      <div class="clm-stage"><img class="clm-img" alt="" draggable="false" decoding="async"></div>
      <div class="clm-sky"></div>
      <div class="clm-overlay"><div class="clm-acc" hidden></div><div class="clm-player" hidden><i></i></div></div>
    </div>
    <div class="clm-top">
      <div class="clm-bar">
        <button type="button" class="clm-back" hidden><svg width="13" height="22" viewBox="0 0 13 22" aria-hidden="true"><path d="M11 2 2 11l9 9" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>Terug</button>
        <div class="clm-title"></div>
      </div>
      <div class="clm-dist">
        <div class="clm-d clm-dfront"><span class="clm-l">Voor</span><span class="clm-v">${DASH}</span></div>
        <div class="clm-d clm-dcenter"><span class="clm-l">Hole</span><span class="clm-v">${DASH}</span></div>
        <div class="clm-d clm-dback"><span class="clm-l">Achter</span><span class="clm-v">${DASH}</span></div>
      </div>
      <div class="clm-origin" role="status"></div>
      <div class="clm-msg" role="status" hidden><strong>Tekening niet beschikbaar</strong><span>De afstanden werken wel.</span></div>
    </div>
    <div class="clm-actions">
      <button type="button" class="clm-pill clm-sat" hidden>${ICON_SAT}Satelliet</button>
      <button type="button" class="clm-pill clm-recenter" hidden>${ICON_HOLE}Hole tonen</button>
    </div>
    <div class="clm-attrib">Tekening © Golfclub Cleydael · afstanden © OpenStreetMap-bijdragers</div>`;
  container.appendChild(root);
  const $ = (s) => root.querySelector(s);
  const view = $('.clm-view'), stage = $('.clm-stage'), img = $('.clm-img'), dot = $('.clm-player'), halo = $('.clm-acc'), msg = $('.clm-msg'), sky = $('.clm-sky');

  let destroyed = false, watchId = null, player = null, gpsStatus = 'searching', userMoved = false;
  let holeIdx = Math.max(0, Math.min(geo.holes.length - 1, (o.hole | 0) - 1));
  let draw = null, loadToken = 0, anim = 0, fit = 1;
  const cam = { s: 1, tx: 0, ty: 0 };
  const cleanups = [];
  const on = (target, ev, fn, opt) => { target.addEventListener(ev, fn, opt); cleanups.push(() => target.removeEventListener(ev, fn, opt)); };

  if (o.onBack) { const b = $('.clm-back'); b.hidden = false; on(b, 'click', () => o.onBack()); }
  if (o.onSatellite) { const b = $('.clm-sat'); b.hidden = false; on(b, 'click', () => o.onSatellite()); }

  // ---- hole model (same as coursemap.js) ----
  const H = () => geo.holes[holeIdx];
  const card = (h) => o.scorecard?.find((c) => c.n === h.n) || null;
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
  const atHole = () => !!player && distance([player.lon, player.lat], H().green.center) <= lineLength(playPath(H())) + 60;

  /** DistanceInfo: { state: 'ok'|'far'|'searching'|'denied', front, center, back, accuracy } (metres) */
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
    $('.clm-title').textContent = `Hole ${h.n} · Par ${c?.par ?? h.par} · ${len} m`;
    const d = getDistances();
    $('.clm-dfront .clm-v').textContent = d.front ?? DASH;
    $('.clm-dcenter .clm-v').textContent = d.center ?? DASH;
    $('.clm-dback .clm-v').textContent = d.back ?? DASH;
    $('.clm-origin').textContent = {
      ok: d.accuracy > POOR_ACCURACY_M ? `± ${d.accuracy} m` : 'meter vanaf jouw positie',
      far: 'Je bent niet bij deze hole',
      searching: 'Zoeken naar je positie…',
      denied: 'Geef Golfero toegang tot je locatie',
    }[d.state];
    root.classList.toggle('clm-nodist', d.state !== 'ok');
    o.onDistances?.(d);
  }

  // ---- camera: the drawing lies on a tilted plane (looking from behind the tee towards the green) ----
  // Two steps: (1) a flat 2D camera cam = { s, tx, ty } puts image px (x,y) on a "flat" plane
  // F = (tx + s*x, ty + s*y) in view px; (2) a fixed tilt (rotateX TILT_DEG around the bottom edge of the
  // view, perspective distance D) projects F to the screen. Pan/zoom work in flat coordinates.
  const viewSize = () => [view.clientWidth, view.clientHeight];
  const topSafe = () => $('.clm-top').getBoundingClientRect().bottom - view.getBoundingClientRect().top + 10;
  const bottomSafe = () => { const [, Hh] = viewSize(); const a = $('.clm-actions').getBoundingClientRect(), v = view.getBoundingClientRect(); return Math.min(Hh - 30, a.top - v.top - 8); };
  const tilt = { cx: 0, yp: 0, k: 0, c: 1 };
  function setTilt() {
    const [W, Hh] = viewSize(), th = rad(TILT_DEG), D = Math.max(800, Hh * 1.5);
    Object.assign(tilt, { cx: W / 2, yp: Hh, k: Math.sin(th) / D, c: Math.cos(th) });
  }
  /** flat (X,Y) -> screen [u, v, w] */
  function flatToScreen(X, Y) { const dy = Y - tilt.yp, w = 1 - dy * tilt.k; return [tilt.cx + (X - tilt.cx) / w, tilt.yp + dy * tilt.c / w, w]; }
  /** screen (u,v) -> flat [X, Y] */
  function screenToFlat(u, v) { const a = v - tilt.yp, dy = a / (tilt.c + a * tilt.k), w = 1 - dy * tilt.k; return [tilt.cx + (u - tilt.cx) * w, tilt.yp + dy]; }
  const imgToScreen = (c, x, y) => flatToScreen(c.tx + c.s * x, c.ty + c.s * y);
  let fitS = 1, widthFit = 1;
  function clampCam(c) {
    if (!draw) return c;
    const [W, Hh] = viewSize();
    c.s = Math.max(fitS * MIN_ZOOM, Math.min(widthFit * MAX_ZOOM, c.s));
    // keep the drawing under the middle of the screen
    const [Xc, Yc] = screenToFlat(W / 2, (topSafe() + Hh) / 2);
    c.tx = Math.max(Xc - draw.width * c.s, Math.min(Xc, c.tx));
    c.ty = Math.max(Yc - draw.height * c.s, Math.min(Yc, c.ty));
    // never let the near edge come too close to the eye (w > 0.4)
    c.ty = Math.min(c.ty, tilt.yp + 0.6 / tilt.k - draw.height * c.s);
    return c;
  }
  function apply() {
    if (destroyed) return;
    const { s, tx, ty } = cam, { cx, yp, k, c } = tilt, t0 = ty - yp;
    // CSS matrix3d (column-major): u = X'/W', v = Y'/W' for image px (x, y)
    const m = [s, 0, 0, 0, -cx * s * k, (c - yp * k) * s, 0, -s * k, 0, 0, 1, 0, tx - cx * t0 * k, yp * (1 - t0 * k) + c * t0, 0, 1 - t0 * k];
    stage.style.transform = `matrix3d(${m.join(',')})`;
    if (!player || !draw) { dot.hidden = halo.hidden = true; return; }
    const [x, y] = draw.toPx([player.lon, player.lat]);
    const [sx, sy, w] = imgToScreen(cam, x, y);
    if (!(w > 0.05)) { dot.hidden = halo.hidden = true; return; }
    dot.hidden = false; dot.style.transform = `translate(${sx - 12}px, ${sy - 12}px)`;
    const r = Math.min(150, Math.max(0, player.accuracy || 0)) / draw.mPerPx * s; // flat px
    const rx = r / w, ry = r * c / (w * w);
    halo.hidden = rx < 6;
    halo.style.width = `${2 * rx}px`; halo.style.height = `${2 * ry}px`;
    halo.style.transform = `translate(${sx - rx}px, ${sy - ry}px)`;
  }
  /** Whole hole (tee, or the player when farther back, to the green) between the card and the buttons. */
  function defaultCam() {
    const c = { s: 1, tx: 0, ty: 0 };
    if (!draw) return c;
    const [W] = viewSize(), h = H();
    const top = topSafe() + 24, bottom = bottomSafe();
    const g = h.green.polygon.map((p) => draw.toPx(p)), tee = draw.toPx(teeOf(h).pos);
    let near = tee;
    if (player && atHole()) { const p = draw.toPx([player.lon, player.lat]); if (p[1] > near[1]) near = p; }
    const yFar = Math.min(...g.map((p) => p[1])) - 25, yNear = near[1] + 70;
    const xMid = (Math.min(near[0], ...g.map((p) => p[0])) + Math.max(near[0], ...g.map((p) => p[0]))) / 2;
    const place = (s) => { // near edge on `bottom`, returns screen v of the far edge
      const [, Yb] = screenToFlat(tilt.cx, bottom);
      c.s = s; c.ty = Yb - s * yNear; c.tx = tilt.cx - s * xMid;
      return imgToScreen(c, xMid, yFar)[1];
    };
    let lo = 0.02, hi = widthFit * 2.6;
    if (place(hi) >= top) lo = hi;
    else for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (place(m) >= top) lo = m; else hi = m; }
    place(lo);
    fitS = lo;
    return clampCam(c);
  }
  function moveTo(target, animate) {
    cancelAnimationFrame(anim);
    if (!animate || reduceMotion()) { Object.assign(cam, target); apply(); return; }
    const from = { ...cam }, t0 = performance.now();
    const step = (now) => {
      if (destroyed) return;
      const k = Math.min(1, (now - t0) / 300), e = 1 - (1 - k) ** 3;
      cam.s = from.s + (target.s - from.s) * e; cam.tx = from.tx + (target.tx - from.tx) * e; cam.ty = from.ty + (target.ty - from.ty) * e;
      apply(); if (k < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }
  function setUserMoved(v) { userMoved = v; $('.clm-recenter').hidden = !v || !draw; }
  function showDefaultView({ animate = true } = {}) { setUserMoved(false); moveTo(defaultCam(), animate); }
  on($('.clm-recenter'), 'click', () => showDefaultView());
  /** zoom to flat scale s keeping the image point under screen (u,v) in place */
  function zoomAt(u, v, s, from = cam) {
    const [X, Y] = screenToFlat(u, v), ix = (X - from.tx) / from.s, iy = (Y - from.ty) / from.s;
    return clampCam({ s, tx: X - ix * s, ty: Y - iy * s });
  }
  function layout() {
    if (destroyed) return;
    sky.style.height = `${Math.max(0, topSafe() + 40)}px`;
    if (!draw) return;
    setTilt();
    widthFit = viewSize()[0] / draw.width || 1;
    const d = defaultCam();
    if (!userMoved) Object.assign(cam, d); else clampCam(cam);
    apply();
  }
  if ('ResizeObserver' in window) { const ro = new ResizeObserver(() => layout()); ro.observe(root); cleanups.push(() => ro.disconnect()); }
  else on(window, 'resize', layout);

  // ---- gestures: 1 finger pans, 2 fingers pinch, double tap zooms in / back ----
  const pts = new Map();
  let pinch = null, lastTap = 0, lastTapXY = [0, 0], downXY = null, moved = false;
  const local = (e) => { const r = view.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  on(view, 'pointerdown', (e) => {
    if (!draw) return;
    try { view.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    cancelAnimationFrame(anim);
    pts.set(e.pointerId, local(e));
    if (pts.size === 1) { downXY = local(e); moved = false; }
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      const [fa, fb] = [a, b].map((p) => screenToFlat(p[0], p[1]));
      pinch = { d0: Math.hypot(fa[0] - fb[0], fa[1] - fb[1]) || 1, m0: [(fa[0] + fb[0]) / 2, (fa[1] + fb[1]) / 2], cam0: { ...cam } };
    }
  });
  on(view, 'pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    const prev = pts.get(e.pointerId), cur = local(e); pts.set(e.pointerId, cur);
    if (pts.size >= 2 && pinch) { // pinch in flat (untilted) coordinates
      const [a, b] = [...pts.values()].map((p) => screenToFlat(p[0], p[1]));
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], c0 = pinch.cam0;
      const s = Math.max(fitS * MIN_ZOOM, Math.min(widthFit * MAX_ZOOM, c0.s * d / pinch.d0));
      const ix = (pinch.m0[0] - c0.tx) / c0.s, iy = (pinch.m0[1] - c0.ty) / c0.s;
      Object.assign(cam, clampCam({ s, tx: m[0] - ix * s, ty: m[1] - iy * s })); moved = true; setUserMoved(true); apply();
    } else if (pts.size === 1) {
      if (Math.hypot(cur[0] - downXY[0], cur[1] - downXY[1]) > 6) moved = true;
      if (!moved) return;
      const f0 = screenToFlat(prev[0], prev[1]), f1 = screenToFlat(cur[0], cur[1]);
      Object.assign(cam, clampCam({ s: cam.s, tx: cam.tx + f1[0] - f0[0], ty: cam.ty + f1[1] - f0[1] })); setUserMoved(true); apply();
    }
  });
  const up = (e) => {
    if (!pts.has(e.pointerId)) return;
    const p = pts.get(e.pointerId); pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (pts.size === 0 && !moved && e.type === 'pointerup') {
      const now = performance.now();
      if (now - lastTap < 320 && Math.hypot(p[0] - lastTapXY[0], p[1] - lastTapXY[1]) < 30) {
        lastTap = 0;
        if (cam.s < fitS * 1.4) { setUserMoved(true); moveTo(zoomAt(p[0], p[1], fitS * 1.8), true); } else showDefaultView();
      } else { lastTap = now; lastTapXY = p; }
    }
  };
  on(view, 'pointerup', up);
  on(view, 'pointercancel', up);
  on(view, 'wheel', (e) => {
    if (!draw) return;
    e.preventDefault(); const [x, y] = local(e);
    Object.assign(cam, zoomAt(x, y, cam.s * Math.exp(-e.deltaY / 400))); setUserMoved(true); apply();
  }, { passive: false });

  // ---- drawing loading ----
  async function loadDrawing(n) {
    const token = ++loadToken;
    draw = null; apply();
    root.classList.add('clm-loading'); msg.hidden = true; setUserMoved(false);
    let next = null;
    try {
      const res = await fetch(new URL(`hole-${n}.json`, o.holesBase));
      if (!res.ok) throw new Error(`hole-${n}.json: ${res.status}`);
      const meta = await res.json();
      next = drawingTransform(meta);
      if (!next) throw new Error(`hole-${n}.json: ongeldige transformatie`);
      const src = new URL(`hole-${n}.webp`, o.holesBase).href;
      await new Promise((resolve, reject) => {
        const im = new Image(); im.decoding = 'async';
        im.onload = () => resolve(); im.onerror = () => reject(new Error(`hole-${n}.webp laadt niet`));
        im.src = src;
      });
      if (token !== loadToken || destroyed) return;
      img.src = src; img.alt = `Tekening van hole ${n}`;
      stage.style.width = img.style.width = `${next.width}px`;
      stage.style.height = img.style.height = `${next.height}px`;
    } catch (err) {
      if (token !== loadToken || destroyed) return;
      console.info('[clubmap]', err?.message || err);
      next = null; img.removeAttribute('src'); msg.hidden = false;
    }
    root.classList.remove('clm-loading');
    root.classList.toggle('clm-nodrawing', !next);
    draw = next;
    layout();
  }

  // ---- GPS ----
  function startGps() {
    if (!o.gps || watchId !== null || destroyed) return;
    if (!('geolocation' in navigator)) { setGpsStatus('denied'); return; }
    watchId = navigator.geolocation.watchPosition(
      (p) => setPlayerPosition({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }),
      (err) => { if (err.code === 1) setGpsStatus('denied'); o.onGpsError?.(err); },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  }
  function stopGps() { if (watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; } }
  on(document, 'visibilitychange', () => { if (document.hidden) stopGps(); else startGps(); });

  // ---- public ----
  let hadFix = false;
  function setPlayerPosition(pos) {
    if (destroyed) return;
    player = pos && Number.isFinite(pos.lat) && Number.isFinite(pos.lon) ? { lat: pos.lat, lon: pos.lon, accuracy: pos.accuracy || 0 } : null;
    if (player) gpsStatus = 'ok';
    renderHud();
    const first = !hadFix && !!player; if (player) hadFix = true;
    if (draw && !userMoved && player && atHole()) {
      const [x, y] = draw.toPx([player.lon, player.lat]), [W] = viewSize();
      const [sx, sy] = imgToScreen(cam, x, y);
      if (first || sx < 20 || sx > W - 20 || sy < topSafe() || sy > bottomSafe()) { moveTo(defaultCam(), !first); return; }
    }
    apply();
  }
  function setGpsStatus(s) { gpsStatus = s === 'denied' ? 'denied' : 'searching'; renderHud(); }
  async function showHole(n) {
    if (destroyed) return;
    holeIdx = Math.max(0, Math.min(geo.holes.length - 1, (n | 0) - 1));
    hadFix = false;
    renderHud();
    await loadDrawing(H().n);
  }
  function destroy() {
    if (destroyed) return;
    destroyed = true; loadToken++;
    stopGps();
    cancelAnimationFrame(anim);
    cleanups.splice(0).forEach((f) => { try { f(); } catch { /* ignore */ } });
    pts.clear();
    img.removeAttribute('src');
    root.remove();
  }

  const api = {
    get hole() { return holeIdx + 1; },
    get hasDrawing() { return !!draw; },
    showHole, getDistances, setPlayerPosition, setGpsStatus, showDefaultView, destroy,
  };

  renderHud();
  startGps();
  await ownCss;
  if (destroyed) return api;
  await loadDrawing(H().n);
  return api;
}

/** Test helper: point `meters` along the hole line from a tee colour, `lateral` metres right of it. */
export function pointAlongHole(hole, meters, lateral = 0, tee = 'yellow') {
  const g = hole.green.center, start = hole.tees?.[tee] || hole.line[0], path = [start];
  for (const p of hole.line.slice(1, -1)) if (distance(p, g) < distance(start, g) - 10) path.push(p);
  path.push(g);
  return pointAlong(path, meters, lateral);
}
export { lineThroughPolygon, lineLength }; // shared with world3dview.js
