// screens/score.js — the score screen and its scorecard.
// Views:
//   { name: 'score', roundId, edit: false }          running round, hole index = round.current (stored)
//   { name: 'score', roundId, edit: true, hole: i }  editing a finished round (from history)
//   { name: 'card',  roundId, edit }                 scorecard table (from the menu)
//
// Scores: null = not filled in. A hole shows the par as pre-filled value. That value is
// stored when the player taps − / + (for that player) or, in a running round, when
// "Volgende hole" / "Ronde afronden" is tapped (for all players of that hole).

import * as store from '../store.js';
import * as stats from '../stats.js';
import { esc, icon, fmtToPar, fmtDateShort, joinAnd, showDialog, showToast } from '../ui.js';
import { renderScorecard } from '../scorecard.js';

// ---------------------------------------------------------------------------
// Course map (Cleydael only): a full-screen layer on top of the score screen with either
// the club's hole drawing (default) or the 3D satellite map; the user can switch between them.
// Exactly one map is alive at a time. Not persisted: after a reload you simply land on the
// score screen. The score data is never touched. Map modules are imported lazily on first use.

const MAP_COURSE_ID = 'cleydael';
let mapSession = null;           // { layer, hole, current: Promise<map>|null, busy } while open
// Last chosen map view ('drawing' | 'satellite' | '3d'), remembered across app restarts (own localStorage key,
// separate from the game state). Default: the club drawing.
const MAP_VIEW_KEY = 'golfero.mapView';
let preferredView = (() => {
  try { const v = localStorage.getItem(MAP_VIEW_KEY); return v === 'satellite' || v === '3d' ? v : 'drawing'; } catch (e) { return 'drawing'; }
})();
function rememberMapView(kind) {
  preferredView = kind;
  try { localStorage.setItem(MAP_VIEW_KEY, kind); } catch (e) { /* ignore: in-memory fallback */ }
}
let holesPrefetchSent = false;   // ask the service worker once per session to cache all drawings
let worldPrefetchSent = false;   // same for the 3D world, only after 3D was opened (not on mobile data when detectable)
let webglOk = null;              // the 3D option is hidden when WebGL is unavailable
let openingMap = false;
const MAP_VIEWS = [['drawing', 'Tekening'], ['satellite', 'Satelliet'], ['3d', '3D']];

function requestWorldPrefetch() {
  if (worldPrefetchSent) return;
  try {
    const conn = navigator.connection;
    if (conn && (conn.saveData || conn.type === 'cellular')) return; // try again next time
    const c = navigator.serviceWorker && navigator.serviceWorker.controller;
    if (c) { c.postMessage('golfero-prefetch-world3d'); worldPrefetchSent = true; }
  } catch (e) { /* ignore */ }
}

/** The 3-way switch under the map ("Tekening · Satelliet · 3D"); highlights `kind`. */
function renderMapSwitch(sess, kind) {
  for (const b of sess.switchEl.querySelectorAll('button')) {
    const on = b.dataset.view === kind;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
}

function canShowMap(round, edit) {
  return !edit && !!round && round.courseId === MAP_COURSE_ID;
}

function requestHolesPrefetch() {
  if (holesPrefetchSent) return;
  holesPrefetchSent = true;
  try {
    const c = navigator.serviceWorker && navigator.serviceWorker.controller;
    if (c) c.postMessage('golfero-prefetch-holes');
  } catch (e) { /* ignore */ }
}

/**
 * Show `kind` in the session's layer: destroys the current map first, then creates the new one.
 * Resolves true on success (or when the session was closed meanwhile), false on failure.
 */
async function showMapView(sess, kind) {
  if (sess.current) {
    const old = sess.current;
    sess.current = null;
    try { const m = await old; if (m && typeof m.destroy === 'function') m.destroy(); } catch (e) { /* ignore */ }
  }
  if (mapSession !== sess) return true; // closed meanwhile (closeCourseMap cleans up)
  sess.stage.innerHTML = '';
  try {
    const course = store.getCourse(MAP_COURSE_ID);
    const scorecard = course ? course.holes : undefined;
    if (kind === 'satellite') {
      const [mod, geoMod] = await Promise.all([import('../map/coursemap.js'), import('../map/cleydael-geo.js')]);
      if (mapSession !== sess) return true;
      sess.current = mod.createCourseMap(sess.stage, {
        geo: geoMod.CLEYDAEL_GEO,
        hole: sess.hole,
        scorecard,
        gps: true,
        onBack: () => closeCourseMap()
      });
    } else if (kind === '3d') {
      const mod = await import('../map/world3dview.js');
      if (mapSession !== sess) return true;
      const view = mod.create3DView(sess.stage, {
        hole: sess.hole,
        scorecard,
        gps: true,
        onBack: () => closeCourseMap(),
        onError: () => {
          // 'error' from the world, or no 'ready' in time: calmly back to the drawing
          if (mapSession !== sess || sess.current !== view) return;
          showToast('De 3D-kaart kon niet laden.');
          switchMapView(sess, 'drawing');
        }
      });
      sess.current = view;
    } else {
      const mod = await import('../map/clubmap.js');
      if (mapSession !== sess) return true;
      sess.current = mod.createClubMap(sess.stage, {
        hole: sess.hole,
        scorecard,
        gps: true,
        onBack: () => closeCourseMap()
      });
    }
    await sess.current;
    if (mapSession !== sess) return true;
    rememberMapView(kind);
    requestHolesPrefetch(); // also when satellite is the remembered view, so drawings work offline too
    if (kind === '3d') requestWorldPrefetch();
    return true;
  } catch (e) {
    console.error(e);
    return false;
  }
}

async function switchMapView(sess, kind) {
  if (mapSession !== sess) return;
  if (kind === '3d' && webglOk === false) kind = 'drawing';
  renderMapSwitch(sess, kind); // immediate feedback, also for queued taps
  if (sess.busy) { sess.pending = kind; return; } // remember the tap; applied when the current switch ends
  sess.busy = true;
  let ok = await showMapView(sess, kind);
  if (ok) sess.kind = kind;
  // A view requested while we were switching (e.g. "Tekening" tapped on a slow phone): apply it now.
  while (ok && mapSession === sess && sess.pending && sess.pending !== sess.kind) {
    const next = sess.pending;
    sess.pending = null;
    ok = await showMapView(sess, next);
    if (ok) sess.kind = next;
  }
  sess.pending = null;
  sess.busy = false;
  if (mapSession === sess && sess.kind) renderMapSwitch(sess, sess.kind);
  if (!ok && mapSession === sess) {
    closeCourseMap();
    showToast('De kaart kon niet laden.');
  }
}

async function openCourseMap(holeNumber) {
  if (mapSession || openingMap) return; // ignore taps while a map is open or opening
  openingMap = true;
  try {
    if (webglOk === null) {
      try { const m = await import('../map/world3dview.js'); webglOk = m.webglSupported(); } catch (e) { webglOk = false; }
    }
  } finally { openingMap = false; }
  if (mapSession) return;
  const layer = document.createElement('div');
  layer.className = 'map-layer';
  layer.innerHTML = '<div class="map-stage"></div><div class="map-switch" role="group" aria-label="Kaartweergave">' +
    MAP_VIEWS.filter(([k]) => k !== '3d' || webglOk).map(([k, label]) =>
      `<button type="button" data-view="${k}" aria-pressed="false">${label}</button>`).join('') + '</div>';
  document.body.appendChild(layer);
  const sess = { layer, stage: layer.querySelector('.map-stage'), switchEl: layer.querySelector('.map-switch'), hole: holeNumber, current: null, busy: false };
  sess.switchEl.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-view]');
    if (b) switchMapView(sess, b.dataset.view);
  });
  mapSession = sess;
  await switchMapView(sess, preferredView);
}

/** Close and destroy whichever map is active (safe any time, also while opening or switching). */
export function closeCourseMap() {
  const sess = mapSession;
  if (!sess) return;
  mapSession = null;
  sess.layer.style.display = 'none'; // gone from view immediately
  const p = sess.current;
  sess.current = null;
  (async () => {
    try {
      const m = p ? await p : null;
      if (m && typeof m.destroy === 'function') m.destroy();
    } catch (e) { /* ignore */ }
    try { sess.layer.remove(); } catch (e) { /* ignore */ }
  })();
}

// Never keep a hidden map alive (iOS WebGL memory).
window.addEventListener('pagehide', closeCourseMap);

// ---------------------------------------------------------------------------
// Helpers

function clampIdx(i, round) {
  const n = Math.round(Number(i));
  if (!isFinite(n) || n < 0) return 0;
  return Math.min(round.holes.length - 1, n);
}

/** Resolve the round and current hole index for the view, or null. */
function resolve(ctx) {
  const v = ctx.view;
  const round = store.getRound(v.roundId);
  if (!round || !round.holes.length) return null;
  const edit = !!v.edit;
  const idx = clampIdx(edit ? v.hole : round.current, round);
  return { round, edit, idx, last: round.holes.length - 1 };
}

function stored(round, pid, i) {
  const v = stats.playerScores(round, pid)[i];
  return stats.hasScore(v) ? v : null;
}

/** Shown value: stored score or, if empty, the par (pre-fill). */
function shown(round, pid, i) {
  const s = stored(round, pid, i);
  return s == null ? round.holes[i].par : s;
}

/** Score values including the pre-fill of the current hole. */
function valuesWithCurrent(round, pid, idx) {
  return round.holes.map((_, i) => (i === idx ? shown(round, pid, i) : stored(round, pid, i)));
}

function setIdx(ctx, s, i) {
  const idx = clampIdx(i, s.round);
  if (s.edit) {
    ctx.view.hole = idx;
  } else {
    s.round.current = idx;
    store.save();
  }
  ctx.rerender();
}

/** Store the pre-filled values of hole i for every player that has none yet. */
function commitHole(round, i) {
  for (const pid of round.playerIds) {
    if (!Array.isArray(round.scores[pid])) round.scores[pid] = round.holes.map(() => null);
    if (stored(round, pid, i) == null) round.scores[pid][i] = round.holes[i].par;
  }
}

/**
 * Compress hole numbers into ranges, "en" before the last part:
 * [4, 8, 9] -> "4, 8 en 9"; [4, 5, 6, 7] -> "4 t.e.m. 7"; [2, 4, 5, 6] -> "2 en 4 t.e.m. 6".
 * Runs of 3 or more become "a t.e.m. b"; shorter runs are listed one by one.
 */
function holeRanges(nums) {
  const parts = [];
  let i = 0;
  while (i < nums.length) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
    if (j - i >= 2) {
      parts.push(`${nums[i]} t.e.m. ${nums[j]}`);
    } else {
      for (let k = i; k <= j; k++) parts.push(String(nums[k]));
    }
    i = j + 1;
  }
  return joinAnd(parts);
}

function standingText(round, idx) {
  const ids = round.playerIds;
  if (ids.length >= 2) {
    const a = valuesWithCurrent(round, ids[0], idx);
    const b = valuesWithCurrent(round, ids[1], idx);
    let diff = 0;
    for (let i = 0; i < round.holes.length; i++) {
      if (a[i] != null && b[i] != null) diff += a[i] - b[i];
    }
    if (diff === 0) return 'Gelijke stand';
    const ahead = diff < 0 ? ids[0] : ids[1];
    const n = Math.abs(diff);
    return `${store.playerName(ahead)} staat ${n} ${n === 1 ? 'slag' : 'slagen'} voor`;
  }
  const vals = valuesWithCurrent(round, ids[0], idx);
  let rel = 0;
  vals.forEach((v, i) => { if (v != null) rel += v - round.holes[i].par; });
  if (rel === 0) return 'Op par';
  return `${fmtToPar(rel)} tegenover par`;
}

function totalsText(round, pid, idx) {
  const vals = valuesWithCurrent(round, pid, idx);
  let t = 0;
  let rel = 0;
  vals.forEach((v, i) => { if (v != null) { t += v; rel += v - round.holes[i].par; } });
  return `Totaal ${t} · ${fmtToPar(rel)}`;
}

// ---------------------------------------------------------------------------
// Rendering

function panel(round, pid, idx) {
  const v = shown(round, pid, idx);
  const name = esc(store.playerName(pid));
  return `
    <section class="panel">
      <p class="panel-name">${name}</p>
      <div class="panel-ctrl">
        <button class="step step-minus" data-action="minus" data-pid="${pid}" aria-label="${name}: één slag minder" ${v <= store.MIN_STROKES ? 'disabled' : ''}>${icon('minus')}</button>
        <span class="strokes" aria-live="polite">${v}</span>
        <button class="step step-plus" data-action="plus" data-pid="${pid}" aria-label="${name}: één slag meer" ${v >= store.MAX_STROKES ? 'disabled' : ''}>${icon('plus')}</button>
      </div>
      <p class="panel-total">${esc(totalsText(round, pid, idx))}</p>
    </section>`;
}

function holeBar(round, idx) {
  const dots = round.holes.map((h, i) => {
    const filled = round.playerIds.every(pid => stored(round, pid, i) != null);
    const cls = ['dot', filled ? 'is-filled' : '', i === idx ? 'is-current' : ''].join(' ');
    return `<button class="${cls}" data-action="jump" data-i="${i}" aria-label="Hole ${h.n}">${h.n}</button>`;
  }).join('');
  return `<nav class="holebar">${dots}</nav>`;
}

function renderScore(ctx) {
  const s = resolve(ctx);
  if (!s) return ctx.redirect({ name: 'home' });
  const { round, edit, idx, last } = s;
  const hole = round.holes[idx];
  const parLine = `Par ${hole.par}${hole.length ? ' · ' + hole.length + ' m' : ''}`;

  let mainBtn;
  if (idx < last) {
    mainBtn = `<button class="btn btn-primary btn-next" data-action="next"><span>Volgende hole</span>${icon('chevronRight')}</button>`;
  } else if (edit) {
    mainBtn = `<button class="btn btn-primary btn-next" data-action="save-edit">Opslaan</button>`;
  } else {
    mainBtn = `<button class="btn btn-primary btn-next" data-action="finish">Ronde afronden</button>`;
  }

  return `
    <div class="screen score-screen">
      <header class="score-top">
        ${edit
          ? `<button class="text-btn" data-action="save-edit">Klaar</button>`
          : `<button class="text-btn" data-action="menu">Menu</button>`}
        <div class="hole-title">
          <p class="hole-n">Hole ${hole.n}</p>
          <button class="hole-par" data-action="par">${esc(parLine)}${icon('chevronDown')}</button>
        </div>
        ${canShowMap(round, edit)
          ? `<span class="score-top-slot"><button class="text-btn map-btn" data-action="map">${icon('map')}<span>Kaart</span></button></span>`
          : `<span class="score-top-slot" aria-hidden="true"></span>`}
        ${edit ? `<p class="hole-edit">Aanpassen · ${esc(fmtDateShort(round.startedAt))}</p>` : ''}
      </header>
      <p class="standing">${esc(standingText(round, idx))}</p>
      <div class="panels">
        ${round.playerIds.map(pid => panel(round, pid, idx)).join('')}
      </div>
      ${holeBar(round, idx)}
      <footer class="score-bottom">
        <div class="score-bottom-inner">
          <button class="btn btn-secondary btn-prev" data-action="prev" ${idx === 0 ? 'disabled' : ''}>${icon('chevronLeft')}<span>Vorige</span></button>
          ${mainBtn}
        </div>
      </footer>
    </div>`;
}

function renderCard(ctx) {
  const s = resolve(ctx);
  if (!s) return ctx.redirect({ name: 'home' });
  return `
    <div class="screen">
      <header class="topbar">
        <button class="back-btn" data-action="card-back">${icon('chevronLeft')}<span>Terug</span></button>
      </header>
      <h1 class="page-title">Scorekaart</h1>
      ${renderScorecard(s.round, { tappable: true, currentIdx: s.idx })}
    </div>`;
}

export function render(ctx) {
  return ctx.view.name === 'card' ? renderCard(ctx) : renderScore(ctx);
}

// ---------------------------------------------------------------------------
// Shared dialogs

/** "Ronde stoppen?" dialog. Deletes the round when confirmed. Resolves true when stopped. */
export async function confirmStopRound(roundId) {
  const choice = await showDialog({
    title: 'Ronde stoppen?',
    text: 'Gespeelde holes worden niet bewaard.',
    buttons: [
      { label: 'Doorgaan met spelen', value: 'continue', kind: 'primary' },
      { label: 'Stoppen en wissen', value: 'stop', kind: 'danger' }
    ]
  });
  if (choice !== 'stop') return false;
  store.deleteRound(roundId);
  return true;
}

function finishRound(ctx, round) {
  round.finishedAt = new Date().toISOString();
  const st = store.getState();
  if (st.activeRoundId === round.id) st.activeRoundId = null;
  store.save();
  ctx.go({ name: 'finish', roundId: round.id, celebrate: true });
}

// ---------------------------------------------------------------------------
// Actions

function change(ctx, pid, delta) {
  const s = resolve(ctx);
  if (!s || !s.round.playerIds.includes(pid)) return;
  const { round, idx } = s;
  const next = Math.min(store.MAX_STROKES, Math.max(store.MIN_STROKES, shown(round, pid, idx) + delta));
  if (!Array.isArray(round.scores[pid])) round.scores[pid] = round.holes.map(() => null);
  round.scores[pid][idx] = next;
  store.save();
  ctx.rerender();
}

export const actions = {
  minus: (ctx, d) => change(ctx, d.pid, -1),
  plus: (ctx, d) => change(ctx, d.pid, +1),

  prev: ctx => {
    const s = resolve(ctx);
    if (s && s.idx > 0) setIdx(ctx, s, s.idx - 1);
  },

  next: ctx => {
    const s = resolve(ctx);
    if (!s || s.idx >= s.last) return;
    if (!s.edit) commitHole(s.round, s.idx);
    setIdx(ctx, s, s.idx + 1); // saves
  },

  jump: (ctx, d) => {
    const s = resolve(ctx);
    if (s) setIdx(ctx, s, d.i);
  },

  par: async ctx => {
    const s = resolve(ctx);
    if (!s) return;
    const hole = s.round.holes[s.idx];
    const choice = await showDialog({
      title: `Par van hole ${hole.n}`,
      rowButtons: [3, 4, 5, 6].map(p => ({ label: String(p), value: p, kind: p === hole.par ? 'primary' : 'secondary' })),
      buttons: [{ label: 'Annuleren', value: null, kind: 'ghost' }]
    });
    if (![3, 4, 5, 6].includes(choice)) return;
    // Re-resolve: state may have changed while the dialog was open.
    const s2 = resolve(ctx);
    if (!s2 || s2.round !== s.round) return;
    s.round.holes[s.idx].par = choice;
    // For own courses also change the course itself, so it is right next time.
    if (!store.isBuiltinCourse(s.round.courseId)) {
      const course = store.getCourse(s.round.courseId);
      const ch = course && course.holes.find(h => h.n === hole.n);
      if (ch) ch.par = choice;
    }
    store.save();
    ctx.rerender();
  },

  map: ctx => {
    const s = resolve(ctx);
    if (!s || !canShowMap(s.round, s.edit)) return;
    openCourseMap(s.round.holes[s.idx].n);
  },

  menu: async ctx => {
    const s = resolve(ctx);
    if (!s) return;
    const buttons = s.edit
      ? [
          { label: 'Scorekaart', value: 'card' },
          { label: 'Opslaan', value: 'save' }
        ]
      : [
          { label: 'Scorekaart', value: 'card' },
          { label: 'Meten', value: 'measure' },
          { label: 'Ronde stoppen', value: 'stop' },
          { label: 'Naar start', value: 'home' }
        ];
    buttons.push({ label: 'Sluiten', value: null, kind: 'ghost' });
    const choice = await showDialog({ buttons });
    if (choice === 'card') {
      ctx.go({ name: 'card', roundId: s.round.id, edit: s.edit, hole: ctx.view.hole });
    } else if (choice === 'measure') {
      // Measure screen remembers the round (in memory only) for its "Terug naar hole N" button.
      ctx.go({ name: 'measure', fromRoundId: s.round.id });
    } else if (choice === 'home') {
      ctx.go({ name: 'home' });
    } else if (choice === 'save') {
      ctx.go({ name: 'roundDetail', roundId: s.round.id });
    } else if (choice === 'stop') {
      const stopped = await confirmStopRound(s.round.id);
      if (stopped) ctx.go({ name: 'home' });
    }
  },

  finish: async ctx => {
    const s = resolve(ctx);
    if (!s || s.edit) return;
    commitHole(s.round, s.idx);
    store.save();
    ctx.rerender();
    const empty = stats.emptyHoleIndexes(s.round);
    if (empty.length) {
      const nums = empty.map(i => s.round.holes[i].n);
      const text = nums.length === 1
        ? `Hole ${nums[0]} is nog niet ingevuld.`
        : `Holes ${holeRanges(nums)} zijn nog niet ingevuld.`;
      const choice = await showDialog({
        title: 'Nog niet alles ingevuld',
        text,
        buttons: [
          { label: 'Terug', value: 'back', kind: 'primary' },
          { label: 'Toch afronden', value: 'finish', kind: 'secondary' }
        ]
      });
      if (choice !== 'finish') return;
      // Round may have been removed meanwhile (should not happen, but be safe).
      if (!store.getRound(s.round.id)) { ctx.go({ name: 'home' }); return; }
    }
    finishRound(ctx, s.round);
  },

  'save-edit': ctx => {
    ctx.go({ name: 'roundDetail', roundId: ctx.view.roundId });
  },

  // Scorecard view
  'card-back': ctx => {
    const v = ctx.view;
    ctx.go({ name: 'score', roundId: v.roundId, edit: !!v.edit, hole: v.hole });
  },
  'card-hole': (ctx, d) => {
    const v = ctx.view;
    const round = store.getRound(v.roundId);
    if (!round) { ctx.go({ name: 'home' }); return; }
    const i = clampIdx(d.i, round);
    if (v.edit) {
      ctx.go({ name: 'score', roundId: round.id, edit: true, hole: i });
    } else {
      round.current = i;
      store.save();
      ctx.go({ name: 'score', roundId: round.id, edit: false });
    }
  }
};
