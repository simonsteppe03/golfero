// store.js — app state: load, save (synchronous, localStorage), migration,
// defensive normalisation and backup import/export.
//
// Every mutation in the app is: change `getState()` in place, then call `save()`.
// save() writes synchronously, so an iOS kill right after a tap loses nothing.

import { BUILTIN_COURSES } from './courses.js';

export const STORAGE_KEY = 'golfero.v1';
export const SCHEMA = 1;
export const PLAYER_IDS = ['pol', 'lili'];
export const DEFAULT_NAMES = { pol: 'Pol', lili: 'Lili' };
export const MIN_STROKES = 1;
export const MAX_STROKES = 15;

let state = emptyState();
let saveErrorListener = null;

export function emptyState() {
  return {
    schema: SCHEMA,
    players: PLAYER_IDS.map(id => ({ id, name: DEFAULT_NAMES[id] })),
    customCourses: [],
    rounds: [],
    activeRoundId: null,
    measure: null
  };
}

export function getState() {
  return state;
}

/** Called with the error when writing to localStorage fails. */
export function onSaveError(fn) {
  saveErrorListener = typeof fn === 'function' ? fn : null;
}

/** Load state from localStorage. Never throws. Corrupt data is kept aside. */
export function load() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch (e) {
    // localStorage not accessible: run with an empty in-memory state.
    state = emptyState();
    return state;
  }
  if (raw == null) {
    state = emptyState();
    return state;
  }
  try {
    state = normalize(migrate(JSON.parse(raw)));
  } catch (e) {
    // Keep the original string so nothing is ever really lost.
    let keptAside = false;
    try {
      localStorage.setItem(STORAGE_KEY + '.corrupt.' + Date.now(), raw);
      keptAside = true;
    } catch (_) { /* ignore */ }
    state = emptyState();
    // Write the clean state right away, so the corrupt copy is not made again on every start.
    // Only when the copy succeeded: otherwise the original would be overwritten.
    if (keptAside) save();
  }
  return state;
}

/** Write the whole state synchronously. Returns true on success. */
export function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch (e) {
    if (saveErrorListener) {
      try { saveErrorListener(e); } catch (_) { /* ignore */ }
    }
    return false;
  }
}

/** Ask the browser to keep our storage (best effort, never throws). */
export function requestPersist() {
  try {
    const p = navigator.storage && navigator.storage.persist && navigator.storage.persist();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch (e) { /* ignore */ }
}

// ---------------------------------------------------------------------------
// Migration (for future schema versions)

export function migrate(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('invalid state');
  }
  const data = { ...raw };
  if (typeof data.schema !== 'number') data.schema = 1;
  // Future: if (data.schema === 1) { ...convert...; data.schema = 2; }
  return data;
}

// ---------------------------------------------------------------------------
// Normalisation: turns anything into a valid state. Unknown fields are kept.

function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function finite(v) {
  return typeof v === 'number' && isFinite(v);
}

function validIso(v) {
  return typeof v === 'string' && !isNaN(Date.parse(v));
}

function clampInt(v, min, max, fallback) {
  const n = Math.round(Number(v));
  if (!isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function normHole(h, i) {
  if (!isObj(h)) h = {};
  const out = {
    n: clampInt(h.n, 1, 99, i + 1),
    par: clampInt(h.par, 3, 6, 4)
  };
  if (finite(h.length) && h.length > 0) out.length = Math.round(h.length);
  return out;
}

function normLocation(loc) {
  if (isObj(loc) && finite(loc.lat) && finite(loc.lon)) return { lat: loc.lat, lon: loc.lon };
  return undefined;
}

function normScore(v) {
  if (v == null) return null;
  const n = Math.round(Number(v));
  if (!isFinite(n) || n < MIN_STROKES) return null;
  return Math.min(MAX_STROKES, n);
}

function normCourse(c) {
  if (!isObj(c)) return null;
  const holes = Array.isArray(c.holes) ? c.holes.map(normHole) : [];
  if (!holes.length) return null;
  const out = {
    ...c,
    id: typeof c.id === 'string' && c.id ? c.id : newId('c'),
    name: typeof c.name === 'string' && c.name.trim() ? c.name.trim() : 'Baan',
    holes
  };
  const loc = normLocation(c.location);
  if (loc) out.location = loc; else delete out.location;
  return out;
}

function normRound(r) {
  if (!isObj(r)) return null;
  const holes = Array.isArray(r.holes) ? r.holes.map(normHole) : [];
  if (!holes.length) return null;
  const ids = Array.isArray(r.playerIds) ? r.playerIds : [];
  const playerIds = PLAYER_IDS.filter(id => ids.includes(id));
  if (!playerIds.length) return null;
  const scores = {};
  for (const pid of playerIds) {
    const arr = isObj(r.scores) && Array.isArray(r.scores[pid]) ? r.scores[pid] : [];
    scores[pid] = holes.map((_, i) => normScore(arr[i]));
  }
  return {
    ...r,
    id: typeof r.id === 'string' && r.id ? r.id : newId('r'),
    courseId: typeof r.courseId === 'string' ? r.courseId : '',
    courseName: typeof r.courseName === 'string' && r.courseName ? r.courseName : 'Baan',
    startedAt: validIso(r.startedAt) ? r.startedAt : new Date().toISOString(),
    finishedAt: validIso(r.finishedAt) ? r.finishedAt : null,
    holes,
    playerIds,
    scores,
    current: clampInt(r.current, 0, holes.length - 1, 0)
  };
}

export function normalize(raw) {
  if (!isObj(raw)) throw new Error('invalid state');
  const out = { ...raw, schema: SCHEMA };

  const rawPlayers = Array.isArray(raw.players) ? raw.players : [];
  out.players = PLAYER_IDS.map(id => {
    const p = rawPlayers.find(x => isObj(x) && x.id === id);
    const name = p && typeof p.name === 'string' && p.name.trim() ? p.name.trim() : DEFAULT_NAMES[id];
    return { id, name };
  });

  out.customCourses = (Array.isArray(raw.customCourses) ? raw.customCourses : [])
    .map(normCourse).filter(Boolean);

  // Rounds: drop broken ones, make ids unique.
  const seen = new Set();
  out.rounds = [];
  for (const r of (Array.isArray(raw.rounds) ? raw.rounds : [])) {
    const nr = normRound(r);
    if (!nr) continue;
    if (seen.has(nr.id)) nr.id = newId('r');
    seen.add(nr.id);
    out.rounds.push(nr);
  }

  const active = out.rounds.find(r => r.id === raw.activeRoundId && !r.finishedAt);
  out.activeRoundId = active ? active.id : null;

  const m = raw.measure;
  out.measure = isObj(m) && finite(m.lat) && finite(m.lon) && finite(m.t)
    ? { lat: m.lat, lon: m.lon, accuracy: finite(m.accuracy) ? m.accuracy : null, t: m.t }
    : null;

  return out;
}

// ---------------------------------------------------------------------------
// Backup

export function exportBackup() {
  return JSON.stringify(state, null, 2);
}

/** Returns a normalised state from backup text, or null when it is not a valid Golfero backup. */
export function parseBackup(text) {
  try {
    const data = JSON.parse(text);
    if (!isObj(data) || typeof data.schema !== 'number' || !Array.isArray(data.rounds) || !Array.isArray(data.players)) {
      return null;
    }
    return normalize(migrate(data));
  } catch (e) {
    return null;
  }
}

/** Replace all data (backup restore). The previous data is kept aside first. */
export function replaceState(next) {
  try { localStorage.setItem(STORAGE_KEY + '.before-restore', JSON.stringify(state)); } catch (e) { /* ignore */ }
  state = normalize(next);
  return save();
}

// ---------------------------------------------------------------------------
// Lookups

export function newId(prefix) {
  return (prefix || 'id') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function playerName(id) {
  const p = state.players.find(x => x.id === id);
  return (p && p.name) || DEFAULT_NAMES[id] || '';
}

export function isBuiltinCourse(id) {
  return BUILTIN_COURSES.some(c => c.id === id);
}

export function allCourses() {
  return [...BUILTIN_COURSES, ...state.customCourses];
}

export function getCourse(id) {
  return allCourses().find(c => c.id === id) || null;
}

export function getRound(id) {
  return state.rounds.find(r => r.id === id) || null;
}

export function getActiveRound() {
  if (!state.activeRoundId) return null;
  const r = getRound(state.activeRoundId);
  return r && !r.finishedAt ? r : null;
}

/** Display name of the course of a round: the current course name if it still exists. */
export function roundCourseName(round) {
  const c = round && getCourse(round.courseId);
  return (c && c.name) || (round && round.courseName) || '';
}

export function deleteRound(id) {
  state.rounds = state.rounds.filter(r => r.id !== id);
  if (state.activeRoundId === id) state.activeRoundId = null;
  return save();
}
