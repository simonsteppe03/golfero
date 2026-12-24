// world3dview.js — the 3D world of Cleydael (world3d/, iframe, embed mode) with Golfero's distance card.
// Contract with the world page: scratchpad/world3d/EMBED.md (postMessage, all messages carry golfero3d: 1).
//
//   import { create3DView, webglSupported } from './map/world3dview.js';
//   const v = await create3DView(el, { hole: 3, scorecard, gps: true, onBack, onError: (msg) => fallback() });
//   v.showHole(4); v.destroy();
//
// Resolves as soon as the iframe is in place (a calm "3D-wereld laden…" shows until the world posts 'ready').
// onError(message) fires on an 'error' message or when 'ready' does not arrive within READY_TIMEOUT_MS.

import { CLEYDAEL_GEO } from './cleydael-geo.js';
import { distance, lineThroughPolygon, lineLength } from './clubmap.js';

const HERE = new URL('.', import.meta.url);
const WORLD = new URL('../../world3d/index.html', import.meta.url);
const READY_TIMEOUT_MS = 15000;
const POOR_ACCURACY_M = 30;
const DASH = '—';
const TEE_FALLBACK = ['yellow', 'white', 'onbekend', 'blue', 'black', 'red', 'orange'];

export function webglSupported() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch { return false; }
}

const cssLoads = new Map();
function addCss(href) {
  if (!cssLoads.has(href)) cssLoads.set(href, new Promise((resolve) => {
    if (document.querySelector(`link[href="${href}"]`)) return resolve();
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; l.onload = l.onerror = () => resolve();
    document.head.appendChild(l);
  }));
  return cssLoads.get(href);
}

const ICON_FLY = '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 6.3v7.4l6-3.7z" fill="currentColor"/></svg>';
const ICON_HOLE = '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="6.5" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="10" cy="10" r="2.3" fill="currentColor"/></svg>';

export async function create3DView(container, options = {}) {
  const o = { geo: CLEYDAEL_GEO, hole: 1, tee: 'yellow', scorecard: null, gps: true, onBack: null, onError: null, onReady: null, worldUrl: WORLD, ...Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined)) };
  const geo = o.geo;
  await Promise.all([addCss(new URL('clubmap.css', HERE).href), addCss(new URL('world3dview.css', HERE).href)]);

  const root = document.createElement('div'); root.className = 'clm-root w3v-root';
  root.innerHTML = `
    <div class="w3v-frame"></div>
    <div class="w3v-loading" role="status">3D-wereld laden…</div>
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
    </div>
    <div class="clm-actions">
      <button type="button" class="clm-pill w3v-fly" disabled>${ICON_FLY}Vlucht</button>
      <button type="button" class="clm-pill w3v-recenter" disabled>${ICON_HOLE}Hole tonen</button>
    </div>`;
  container.appendChild(root);
  const $ = (s) => root.querySelector(s);

  let destroyed = false, ready = false, failed = false, watchId = null, player = null, gpsStatus = 'searching', timer = 0;
  let holeIdx = Math.max(0, Math.min(geo.holes.length - 1, (o.hole | 0) - 1));
  const cleanups = [];
  const on = (t, ev, fn, opt) => { t.addEventListener(ev, fn, opt); cleanups.push(() => t.removeEventListener(ev, fn, opt)); };

  // ---- distances (same logic as clubmap/coursemap) ----
  const H = () => geo.holes[holeIdx];
  const card = (h) => o.scorecard?.find((c) => c.n === h.n) || null;
  function pathFrom(h, pos) { const g = h.green.center, path = [pos]; for (const p of h.line.slice(1, -1)) if (distance(p, g) < distance(pos, g) - 10) path.push(p); path.push(g); return path; }
  function teeOf(h) {
    const want = card(h)?.length; let t = null, best = Infinity;
    if (want) for (const pos of Object.values(h.tees || {})) { const d = Math.abs(lineLength(pathFrom(h, pos)) - want); if (d < best) { best = d; t = pos; } }
    if (!t || best > 25) { t = null; for (const c of [o.tee, ...TEE_FALLBACK]) if (h.tees?.[c]) { t = h.tees[c]; break; } }
    return t || h.line[0];
  }
  const playPath = (h) => pathFrom(h, teeOf(h));
  const atHole = () => !!player && distance([player.lon, player.lat], H().green.center) <= lineLength(playPath(H())) + 60;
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
    const h = H(), c = card(h);
    const t = $('.clm-title'); t.textContent = `Hole ${h.n} · Par ${c?.par ?? h.par}`;
    const len = document.createElement('span'); len.className = 'w3v-len';
    len.textContent = ` · ${c?.length ?? Math.round(lineLength(playPath(h)))} m`; t.appendChild(len);
    const d = getDistances();
    $('.clm-dfront .clm-v').textContent = d.front ?? DASH;
    $('.clm-dcenter .clm-v').textContent = d.center ?? DASH;
    $('.clm-dback .clm-v').textContent = d.back ?? DASH;
    $('.clm-origin').textContent = { ok: d.accuracy > POOR_ACCURACY_M ? `± ${d.accuracy} m` : 'meter vanaf jouw positie', far: 'Je bent niet bij deze hole', searching: 'Zoeken naar je positie…', denied: 'Geef Golfero toegang tot je locatie' }[d.state];
    root.classList.toggle('clm-nodist', d.state !== 'ok');
  }

  // ---- iframe ----
  const iframe = document.createElement('iframe');
  iframe.className = 'w3v-iframe'; iframe.title = '3D-kaart van Golfclub Cleydael';
  iframe.setAttribute('allow', 'fullscreen');
  const url = new URL(o.worldUrl); url.searchParams.set('embed', '1'); url.searchParams.set('hole', String(H().n));
  iframe.src = url.href;
  $('.w3v-frame').appendChild(iframe);
  const post = (msg) => { try { if (!destroyed) iframe.contentWindow?.postMessage({ golfero3d: 1, ...msg }, '*'); } catch { /* ignore */ } };
  const sendGps = () => post(player ? { type: 'gps', lat: player.lat, lon: player.lon, acc: player.accuracy || 0 } : { type: 'gps', lat: null, lon: null, acc: null });
  function fail(message) {
    if (failed || destroyed) return; failed = true; clearTimeout(timer);
    o.onError?.(message || 'De 3D-kaart kon niet laden.');
  }
  on(window, 'message', (e) => {
    if (e.source !== iframe.contentWindow || !e.data || e.data.golfero3d !== 1) return;
    const m = e.data;
    if (m.type === 'ready' && !ready) {
      ready = true; clearTimeout(timer); root.classList.add('w3v-ready');
      $('.w3v-fly').disabled = $('.w3v-recenter').disabled = false;
      sendGps(); if (document.hidden) post({ type: 'pause' });
      o.onReady?.();
    } else if (m.type === 'error') fail(m.message);
    else if (m.type === 'flydone') { root.classList.remove('w3v-flying', 'w3v-cardmin'); $('.w3v-fly').disabled = false; }
  });
  timer = setTimeout(() => { if (!ready) fail('timeout'); }, READY_TIMEOUT_MS);
  on($('.w3v-fly'), 'click', () => { if (!ready) return; root.classList.add('w3v-flying', 'w3v-cardmin'); $('.w3v-fly').disabled = true; post({ type: 'fly' }); });
  on($('.w3v-recenter'), 'click', () => { if (!ready) return; root.classList.remove('w3v-flying', 'w3v-cardmin'); $('.w3v-fly').disabled = false; post({ type: 'recenter' }); });
  // collapsed card during Vlucht: a tap (not on Terug) opens it again
  on($('.clm-top'), 'click', (e) => { if (!e.target.closest('.clm-back')) root.classList.remove('w3v-cardmin'); });
  if (o.onBack) { const b = $('.clm-back'); b.hidden = false; on(b, 'click', () => o.onBack()); }

  // ---- GPS ----
  function setPlayerPosition(pos) {
    if (destroyed) return;
    player = pos && Number.isFinite(pos.lat) && Number.isFinite(pos.lon) ? { lat: pos.lat, lon: pos.lon, accuracy: pos.accuracy || 0 } : null;
    if (player) gpsStatus = 'ok';
    renderHud(); if (ready) sendGps();
  }
  function setGpsStatus(s) { gpsStatus = s === 'denied' ? 'denied' : 'searching'; renderHud(); }
  function startGps() {
    if (!o.gps || watchId !== null || destroyed) return;
    if (!('geolocation' in navigator)) { setGpsStatus('denied'); return; }
    watchId = navigator.geolocation.watchPosition(
      (p) => setPlayerPosition({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }),
      (err) => { if (err.code === 1) setGpsStatus('denied'); },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  }
  function stopGps() { if (watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; } }
  on(document, 'visibilitychange', () => {
    if (document.hidden) { stopGps(); post({ type: 'pause' }); } else { startGps(); post({ type: 'resume' }); }
  });

  function showHole(n) {
    if (destroyed) return;
    holeIdx = Math.max(0, Math.min(geo.holes.length - 1, (n | 0) - 1));
    renderHud(); root.classList.remove('w3v-flying', 'w3v-cardmin'); if (ready) $('.w3v-fly').disabled = false;
    post({ type: 'hole', hole: H().n });
  }
  function destroy() {
    if (destroyed) return;
    destroyed = true; clearTimeout(timer); stopGps();
    cleanups.splice(0).forEach((f) => { try { f(); } catch { /* ignore */ } });
    try { iframe.src = 'about:blank'; } catch { /* ignore */ }
    iframe.remove(); root.remove(); // frees the iframe's WebGL context
  }

  renderHud();
  if (!webglSupported()) setTimeout(() => fail('webgl'), 0);
  startGps();
  return {
    get hole() { return holeIdx + 1; },
    get ready() { return ready; },
    showHole, getDistances, setPlayerPosition, setGpsStatus, destroy,
  };
}
