// stats.js — pure functions: standings, champion, streak, records, milestones, km.
// Nothing here is stored; everything is recomputed from the rounds, so editing or
// deleting a round is always reflected correctly.
// Functions return structured data; the screens turn it into text.

export const POL = 'pol';
export const LILI = 'lili';

// ---------------------------------------------------------------------------
// Basic round helpers

export function hasScore(v) {
  return typeof v === 'number' && v >= 1;
}

export function playerScores(round, pid) {
  return round && round.scores && Array.isArray(round.scores[pid]) ? round.scores[pid] : [];
}

function holesOf(round) {
  return round && Array.isArray(round.holes) ? round.holes : [];
}

function playersOf(round) {
  return round && Array.isArray(round.playerIds) ? round.playerIds : [];
}

export function isFinished(round) {
  return !!(round && round.finishedAt);
}

export function hasBoth(round) {
  const ids = playersOf(round);
  return ids.includes(POL) && ids.includes(LILI);
}

/** All holes filled in for this player. */
export function isPlayerComplete(round, pid) {
  const s = playerScores(round, pid);
  const holes = holesOf(round);
  return holes.length > 0 && holes.every((_, i) => hasScore(s[i]));
}

/** All holes filled in for all players of the round. */
export function isRoundComplete(round) {
  const ids = playersOf(round);
  return ids.length > 0 && ids.every(pid => isPlayerComplete(round, pid));
}

/** Sum of filled-in strokes. */
export function total(round, pid) {
  return playerScores(round, pid).reduce((sum, v) => sum + (hasScore(v) ? v : 0), 0);
}

/** Par of the holes this player filled in. */
export function parOfPlayed(round, pid) {
  const s = playerScores(round, pid);
  return holesOf(round).reduce((sum, h, i) => sum + (hasScore(s[i]) ? h.par : 0), 0);
}

export function toPar(round, pid) {
  return total(round, pid) - parOfPlayed(round, pid);
}

export function sumPar(holes) {
  return (Array.isArray(holes) ? holes : []).reduce((sum, h) => sum + (h && h.par ? h.par : 0), 0);
}

/** Hole indexes where at least one player has no score. */
export function emptyHoleIndexes(round) {
  const out = [];
  holesOf(round).forEach((_, i) => {
    if (playersOf(round).some(pid => !hasScore(playerScores(round, pid)[i]))) out.push(i);
  });
  return out;
}

function time(iso) {
  const t = Date.parse(iso);
  return isNaN(t) ? 0 : t;
}

function byStart(a, b) {
  return time(a.startedAt) - time(b.startedAt);
}

export function yearOf(round) {
  return new Date(time(round.startedAt)).getFullYear();
}

function countBirdies(round, pid) {
  const s = playerScores(round, pid);
  return holesOf(round).reduce((n, h, i) => n + (hasScore(s[i]) && s[i] <= h.par - 1 ? 1 : 0), 0);
}

function countPars(round, pid) {
  const s = playerScores(round, pid);
  return holesOf(round).reduce((n, h, i) => n + (hasScore(s[i]) && s[i] === h.par ? 1 : 0), 0);
}

function sameCourse(a, b) {
  return a.courseId ? a.courseId === b.courseId : a.courseName === b.courseName;
}

// ---------------------------------------------------------------------------
// Matches (partijen), standings, champion, streak

/** A match: finished, both players, every hole filled in. */
export function isMatch(round) {
  return isFinished(round) && hasBoth(round) && isRoundComplete(round);
}

/** 'pol' | 'lili' | null (draw). Only meaningful for matches. */
export function matchWinner(round) {
  const a = total(round, POL);
  const b = total(round, LILI);
  if (a < b) return POL;
  if (b < a) return LILI;
  return null;
}

export function matchesChrono(rounds) {
  return (Array.isArray(rounds) ? rounds : []).filter(isMatch).sort(byStart);
}

export function standing(matchList) {
  const s = { pol: 0, lili: 0, draws: 0, played: 0 };
  for (const m of matchList) {
    s.played++;
    const w = matchWinner(m);
    if (w) s[w]++; else s.draws++;
  }
  return s;
}

/** 'pol' | 'lili' | null when equal. */
export function leader(s) {
  if (s.pol > s.lili) return POL;
  if (s.lili > s.pol) return LILI;
  return null;
}

export function yearStanding(rounds, year) {
  return standing(matchesChrono(rounds).filter(m => yearOf(m) === year));
}

// Seasons (meteorological): lente mrt–mei, zomer jun–aug, herfst sep–nov,
// winter dec–feb (december belongs to the winter of the following months).
// key = startYear * 4 + index, so keys sort chronologically.
const SEASON_NAMES = ['Lente', 'Zomer', 'Herfst', 'Winter'];

/** Season of a date (Date | ms | ISO): { key, idx, year, name, title }. */
export function seasonOfDate(d) {
  const dt = d instanceof Date ? d : new Date(typeof d === 'number' ? d : time(d));
  const m = dt.getMonth();
  let y = dt.getFullYear();
  let idx;
  if (m >= 2 && m <= 4) idx = 0;
  else if (m >= 5 && m <= 7) idx = 1;
  else if (m >= 8 && m <= 10) idx = 2;
  else { idx = 3; if (m <= 1) y -= 1; }
  const yearLabel = idx === 3 ? `${y}–${String(y + 1).slice(-2)}` : String(y);
  const name = SEASON_NAMES[idx];
  return { key: y * 4 + idx, idx, year: y, name, title: `${name}kathedraal ${yearLabel}` };
}

export function seasonOf(round) {
  return seasonOfDate(time(round.startedAt));
}

export function seasonStanding(rounds, key) {
  return standing(matchesChrono(rounds).filter(m => seasonOf(m).key === key));
}

/** Honours per season: [{ season, standing, champion }] newest first, only seasons with matches. */
export function seasonHonours(rounds) {
  const byKey = new Map();
  for (const m of matchesChrono(rounds)) {
    const s = seasonOf(m);
    if (!byKey.has(s.key)) byKey.set(s.key, { season: s, list: [] });
    byKey.get(s.key).list.push(m);
  }
  return [...byKey.values()]
    .sort((a, b) => b.season.key - a.season.key)
    .map(({ season, list }) => {
      const s = standing(list);
      return { season, standing: s, champion: leader(s) };
    });
}

/** Current winning streak over all years: { pid, count } or null. A draw breaks it. */
export function currentStreak(rounds) {
  const ms = matchesChrono(rounds);
  let pid = null;
  let count = 0;
  for (let i = ms.length - 1; i >= 0; i--) {
    const w = matchWinner(ms[i]);
    if (!w) break;
    if (pid === null) { pid = w; count = 1; }
    else if (w === pid) count++;
    else break;
  }
  return pid ? { pid, count } : null;
}

/** Honours list: [{ year, standing, champion }] newest year first, only years with matches. */
export function honours(rounds) {
  const byYear = new Map();
  for (const m of matchesChrono(rounds)) {
    const y = yearOf(m);
    if (!byYear.has(y)) byYear.set(y, []);
    byYear.get(y).push(m);
  }
  return [...byYear.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, list]) => {
      const s = standing(list);
      return { year, standing: s, champion: leader(s) };
    });
}

// ---------------------------------------------------------------------------
// Records

/**
 * Per course: [{ courseId, courseName, lastPlayed, standing, best: { [holeCount]: { pol?: {total, toPar, date}, lili?: ... } } }]
 * Only finished rounds; best scores only from rounds the player completed; 9 and 18 holes apart.
 */
export function courseRecords(rounds) {
  const map = new Map();
  const fin = (Array.isArray(rounds) ? rounds : []).filter(isFinished).sort(byStart);
  for (const r of fin) {
    const key = r.courseId || ('name:' + r.courseName);
    let e = map.get(key);
    if (!e) {
      e = { courseId: r.courseId, courseName: r.courseName, lastPlayed: 0, matches: [], best: {} };
      map.set(key, e);
    }
    e.lastPlayed = Math.max(e.lastPlayed, time(r.startedAt));
    if (isMatch(r)) e.matches.push(r);
    const size = holesOf(r).length;
    for (const pid of playersOf(r)) {
      if (!isPlayerComplete(r, pid)) continue;
      const t = total(r, pid);
      if (!e.best[size]) e.best[size] = {};
      const cur = e.best[size][pid];
      if (!cur || t < cur.total) e.best[size][pid] = { total: t, toPar: toPar(r, pid), date: r.startedAt };
    }
  }
  return [...map.values()]
    .map(e => ({ courseId: e.courseId, courseName: e.courseName, lastPlayed: e.lastPlayed, standing: standing(e.matches), best: e.best }))
    .sort((a, b) => b.lastPlayed - a.lastPlayed);
}

/** Personal stats from finished rounds: { rounds, best: {18: {...}, 9: {...}}, birdies, pars }. */
export function personalStats(rounds, pid) {
  const out = { rounds: 0, best: {}, birdies: 0, pars: 0 };
  for (const r of (Array.isArray(rounds) ? rounds : [])) {
    if (!isFinished(r) || !playersOf(r).includes(pid)) continue;
    out.rounds++;
    out.birdies += countBirdies(r, pid);
    out.pars += countPars(r, pid);
    if (isPlayerComplete(r, pid)) {
      const size = holesOf(r).length;
      const t = total(r, pid);
      const cur = out.best[size];
      if (!cur || t < cur.total) out.best[size] = { total: t, toPar: toPar(r, pid), date: r.startedAt, courseName: r.courseName, courseId: r.courseId };
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Km walked (estimate)

const PAR_METERS = { 3: 150, 4: 340, 5: 460, 6: 540 };
const DETOUR = 1.25;

export function holeMeters(h) {
  if (h && typeof h.length === 'number' && h.length > 0) return h.length;
  return PAR_METERS[h && h.par] || PAR_METERS[4];
}

/** Estimated walk of one round: holes where anyone has a score, × 1.25. */
export function roundWalkMeters(round) {
  const ids = playersOf(round);
  let m = 0;
  holesOf(round).forEach((h, i) => {
    if (ids.some(pid => hasScore(playerScores(round, pid)[i]))) m += holeMeters(h);
  });
  return m * DETOUR;
}

/** Km walked together: rounds with both players, finished or not. */
export function togetherKm(rounds) {
  return (Array.isArray(rounds) ? rounds : [])
    .filter(hasBoth)
    .reduce((sum, r) => sum + roundWalkMeters(r), 0) / 1000;
}

// From Aartselaar, as the crow flies, approximately.
export const PLACES = [
  { km: 10, name: 'Antwerpen' },
  { km: 15, name: 'Mechelen' },
  { km: 35, name: 'Brussel' },
  { km: 45, name: 'Leuven' },
  { km: 50, name: 'Gent' },
  { km: 90, name: 'Brugge' },
  { km: 150, name: 'Amsterdam' },
  { km: 270, name: 'Parijs' },
  { km: 330, name: 'Londen' },
  { km: 650, name: 'Berlijn' },
  { km: 1300, name: 'Rome' },
  { km: 40075, name: null, earth: true }
];

/** Largest place with distance <= km, or null below 10 km. */
export function kmComparison(km) {
  let best = null;
  for (const p of PLACES) if (p.km <= km) best = p;
  return best;
}

// ---------------------------------------------------------------------------
// Milestones (only achieved ones)

export const UNDER_THRESHOLDS = [100, 90, 80];
export const ROUNDS_TOGETHER = [10, 25, 50, 100, 200, 300, 400, 500];
export const KM_TOGETHER = [100, 250, 500, 1000, 2500, 5000, 10000];

/**
 * [{ type: 'firstBirdie'|'under'|'roundsTogether'|'kmTogether', pid?, value?, date }] newest first.
 */
export function milestones(rounds, playerIds = [POL, LILI]) {
  const all = (Array.isArray(rounds) ? rounds : []).slice().sort(byStart);
  const fin = all.filter(isFinished);
  const out = [];

  for (const pid of playerIds) {
    // First birdie (or better).
    const fb = fin.find(r => playersOf(r).includes(pid) && countBirdies(r, pid) > 0);
    if (fb) out.push({ type: 'firstBirdie', pid, date: fb.startedAt });
    // First complete 18-hole round under X. Per round only the best (lowest) new threshold;
    // under 80 implies under 90/100, so those are never added later.
    let earned = Infinity; // lowest threshold earned so far
    for (const r of fin) {
      if (!playersOf(r).includes(pid) || holesOf(r).length !== 18 || !isPlayerComplete(r, pid)) continue;
      const t = total(r, pid);
      const reached = UNDER_THRESHOLDS.filter(limit => t < limit && limit < earned);
      if (!reached.length) continue;
      earned = Math.min(...reached);
      out.push({ type: 'under', pid, value: earned, date: r.startedAt });
    }
  }

  // Finished rounds together.
  let n = 0;
  for (const r of fin) {
    if (!hasBoth(r)) continue;
    n++;
    if (ROUNDS_TOGETHER.includes(n)) out.push({ type: 'roundsTogether', value: n, date: r.startedAt });
  }

  // Km together (same basis as togetherKm). Per round only the highest threshold crossed.
  let km = 0;
  let next = 0;
  for (const r of all) {
    if (!hasBoth(r)) continue;
    km += roundWalkMeters(r) / 1000;
    let crossed = null;
    while (next < KM_TOGETHER.length && km >= KM_TOGETHER[next]) {
      crossed = KM_TOGETHER[next];
      next++;
    }
    if (crossed !== null) out.push({ type: 'kmTogether', value: crossed, date: r.startedAt });
  }

  return dedupeSameDay(out).sort((a, b) => time(b.date) - time(a.date));
}

/**
 * Same family + same player on the same calendar day: keep only the best one
 * (e.g. two rounds on one day: "onder de 90" and "onder de 80" -> only "onder de 80").
 */
function dedupeSameDay(list) {
  const better = (a, b) => (a.type === 'under' ? a.value < b.value : a.value > b.value);
  const map = new Map();
  for (const m of list) {
    const d = new Date(time(m.date));
    const key = [m.type, m.pid || '', d.getFullYear(), d.getMonth(), d.getDate()].join('|');
    const cur = map.get(key);
    if (!cur || (m.value != null && cur.value != null && better(m, cur))) map.set(key, m);
  }
  return [...map.values()];
}

// ---------------------------------------------------------------------------
// Highlights for the end-of-round screen (max 3)

/** [{ type: 'courseRecord', pid, total } | { type: 'firstBirdie', pid } | { type: 'takesLead', pid }] */
export function roundHighlights(rounds, roundId) {
  const list = Array.isArray(rounds) ? rounds : [];
  const r = list.find(x => x.id === roundId);
  if (!r || !isFinished(r)) return [];
  const others = list.filter(x => x.id !== roundId);
  const out = [];

  // New course record (only when an earlier record existed and is beaten).
  for (const pid of playersOf(r)) {
    if (!isPlayerComplete(r, pid)) continue;
    const prev = others
      .filter(o => isFinished(o) && sameCourse(o, r) && holesOf(o).length === holesOf(r).length &&
        playersOf(o).includes(pid) && isPlayerComplete(o, pid))
      .map(o => total(o, pid));
    const t = total(r, pid);
    if (prev.length && t < Math.min(...prev)) out.push({ type: 'courseRecord', pid, total: t });
  }

  // First birdie ever.
  for (const pid of playersOf(r)) {
    if (countBirdies(r, pid) === 0) continue;
    const earlier = others.some(o => isFinished(o) && playersOf(o).includes(pid) && countBirdies(o, pid) > 0);
    if (!earlier) out.push({ type: 'firstBirdie', pid });
  }

  // Takes the lead in this season's standing.
  if (isMatch(r)) {
    const w = matchWinner(r);
    if (w) {
      const k = seasonOf(r).key;
      const before = leader(seasonStanding(others, k));
      const after = leader(seasonStanding(list, k));
      if (after === w && before !== w) out.push({ type: 'takesLead', pid: w });
    }
  }

  return out.slice(0, 3);
}
