// screens/newround.js — new round: step 1 choose course, step 2 holes + players + Start.
// View: { name: 'new', courseId: null|string, part: 'all'|'front'|'back', players: { pol, lili } }

import * as store from '../store.js';
import * as stats from '../stats.js';
import { esc, icon, showDialog } from '../ui.js';
import { weatherSlot, fillWeather } from '../weatherline.js';
import { BUILTIN_COURSES } from '../courses.js';
import { confirmStopRound } from './score.js';

/**
 * Dialog when a round is still running. Resolves true when the caller may continue
 * with a new round (the running round was stopped), false otherwise.
 */
export async function askAboutActiveRound(ctx) {
  const active = store.getActiveRound();
  if (!active) return true;
  const choice = await showDialog({
    title: 'Ronde bezig',
    text: 'Er is nog een ronde bezig. Verder spelen of stoppen?',
    buttons: [
      { label: 'Verder spelen', value: 'resume', kind: 'primary' },
      { label: 'Ronde stoppen', value: 'stop', kind: 'secondary' }
    ]
  });
  if (choice === 'resume') {
    ctx.go({ name: 'score', roundId: active.id, edit: false });
    return false;
  }
  if (choice === 'stop') {
    return confirmStopRound(active.id);
  }
  return false;
}

/** Courses for step 1: Cleydael (built-in) first, then own courses, most recently played first. */
function orderedCourses() {
  const st = store.getState();
  const last = new Map();
  for (const r of st.rounds) {
    const t = Date.parse(r.startedAt) || 0;
    if (!last.has(r.courseId) || last.get(r.courseId) < t) last.set(r.courseId, t);
  }
  // Own courses: played ones by last played (newest first), then unplayed (newest added first).
  const own = st.customCourses.map((c, i) => ({ c, i }))
    .sort((a, b) => {
      const ta = last.get(a.c.id) || 0;
      const tb = last.get(b.c.id) || 0;
      if (ta !== tb) return tb - ta;
      return b.i - a.i;
    })
    .map(x => x.c);
  return [...BUILTIN_COURSES, ...own];
}

function courseRow(c) {
  const holes = c.holes.length;
  return `
    <button class="list-row" data-action="pick-course" data-id="${esc(c.id)}">
      <span class="lr-main">
        <span class="lr-title">${esc(c.name)}</span>
        <span class="lr-sub">${holes} holes · par ${stats.sumPar(c.holes)}</span>
      </span>
      ${icon('chevronRight', 'lr-chev')}
    </button>`;
}

function renderStep1() {
  return `
    <div class="screen">
      <header class="topbar">
        <button class="back-btn" data-action="back">${icon('chevronLeft')}<span>Terug</span></button>
      </header>
      <h1 class="page-title">Nieuwe ronde</h1>
      <div class="list">
        ${orderedCourses().map(courseRow).join('')}
        <button class="list-row list-row-add" data-action="add-course">
          <span class="lr-main"><span class="lr-title">+ Andere baan toevoegen</span></span>
        </button>
      </div>
    </div>`;
}

function renderStep2(ctx, course) {
  const v = ctx.view;
  const is18 = course.holes.length === 18;
  // Selected style = same as the player toggles (soft green + border + check), so Start stays the only dark button.
  const opt = (part, label, extra) => {
    const on = v.part === part;
    return `<button class="choice ${extra || ''} ${on ? 'is-on' : ''}" data-action="part" data-part="${part}" aria-pressed="${on}">` +
      `<span>${label}</span>${on ? icon('check', 'choice-check') : ''}</button>`;
  };
  const toggle = pid => {
    const on = !!v.players[pid];
    return `
      <button class="toggle ${on ? 'is-on' : ''}" data-action="toggle-player" data-pid="${pid}" aria-pressed="${on}">
        <span class="toggle-name">${esc(store.playerName(pid))}</span>
        <span class="toggle-box">${on ? icon('check') : ''}</span>
      </button>`;
  };

  return `
    <div class="screen">
      <header class="topbar">
        <button class="back-btn" data-action="back">${icon('chevronLeft')}<span>Terug</span></button>
      </header>
      <h1 class="page-title">${esc(course.name)}</h1>
      ${weatherSlot('wx-new', course, { withName: false })}
      ${is18 ? `
        <div class="choices">
          ${opt('all', '18 holes', 'choice-wide')}
          <div class="choices-pair">
            ${opt('front', 'Holes 1–9')}
            ${opt('back', 'Holes 10–18')}
          </div>
        </div>` : ''}
      <h2 class="section-title">Wie speelt mee?</h2>
      <div class="toggles">
        ${toggle('pol')}
        ${toggle('lili')}
      </div>
      <div class="push-bottom">
        <button class="btn btn-primary btn-large" data-action="start">Start</button>
      </div>
    </div>`;
}

export function render(ctx) {
  const v = ctx.view;
  if (!v.players) v.players = { pol: true, lili: true };
  if (!v.part) v.part = 'all';
  // Only Cleydael is played: without a (valid) course, fall back to Cleydael.
  // renderStep1 (course choice) stays in the code but is no longer used.
  let course = v.courseId ? store.getCourse(v.courseId) : null;
  if (!course && BUILTIN_COURSES[0]) { course = BUILTIN_COURSES[0]; v.courseId = course.id; }
  return course ? renderStep2(ctx, course) : renderStep1();
}

export function after(ctx) {
  const course = ctx.view.courseId ? store.getCourse(ctx.view.courseId) : null;
  if (course) fillWeather('wx-new', course, { withName: false });
}

function holesForPart(course, part) {
  const holes = course.holes;
  if (holes.length !== 18 || part === 'all') return holes;
  return part === 'front' ? holes.slice(0, 9) : holes.slice(9, 18);
}

export const actions = {
  back: ctx => ctx.go({ name: 'home' }),
  'pick-course': (ctx, d) => {
    if (!store.getCourse(d.id)) return;
    ctx.go({ ...ctx.view, courseId: d.id, part: 'all' });
  },
  'add-course': ctx => ctx.go({ name: 'addCourse', draft: { name: '', size: 18, location: null } }),
  part: (ctx, d) => {
    if (!['all', 'front', 'back'].includes(d.part)) return;
    ctx.view.part = d.part;
    ctx.rerender();
  },
  'toggle-player': (ctx, d) => {
    const p = ctx.view.players;
    if (!(d.pid in p)) return;
    // At least one player must stay on.
    if (p[d.pid] && store.PLAYER_IDS.filter(id => p[id]).length <= 1) return;
    p[d.pid] = !p[d.pid];
    ctx.rerender();
  },
  start: async ctx => {
    const v = ctx.view;
    const course = store.getCourse(v.courseId);
    if (!course) { ctx.rerender(); return; }
    // Safety: never two running rounds.
    if (store.getActiveRound()) {
      const ok = await askAboutActiveRound(ctx);
      if (!ok) return;
    }
    const playerIds = store.PLAYER_IDS.filter(id => v.players[id]);
    if (!playerIds.length) return;
    const holes = holesForPart(course, v.part).map(h => {
      const copy = { n: h.n, par: h.par };
      if (h.length) copy.length = h.length;
      return copy;
    });
    const scores = {};
    for (const pid of playerIds) scores[pid] = holes.map(() => null);
    const round = {
      id: store.newId('r'),
      courseId: course.id,
      courseName: course.name,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      holes,
      playerIds,
      scores,
      current: 0
    };
    const st = store.getState();
    st.rounds.push(round);
    st.activeRoundId = round.id;
    store.save();
    ctx.go({ name: 'score', roundId: round.id, edit: false });
  }
};
