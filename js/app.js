// app.js — startup, view handling, rendering and event delegation.
//
// No routing / history: the current screen is a plain `view` object in memory.
// Persistent data lives in store.js; after a restart the start rules below decide the screen.

import * as store from './store.js';
import { showToast, isDialogOpen } from './ui.js';
import * as home from './screens/home.js';
import * as newRound from './screens/newround.js';
import * as addCourse from './screens/addcourse.js';
import * as score from './screens/score.js';
import * as finish from './screens/finish.js';
import * as rounds from './screens/rounds.js';
import * as records from './screens/records.js';
import * as measure from './screens/measure.js';
import * as settings from './screens/settings.js';

const SCREENS = {
  home,
  new: newRound,
  addCourse,
  score,
  card: score,
  finish,
  rounds,
  roundDetail: rounds,
  records,
  measure,
  settings
};

const RESUME_WINDOW_MS = 14 * 60 * 60 * 1000;

const appEl = document.getElementById('app');
let view = { name: 'home' };

// Context handed to every screen.
const ctx = {
  get view() { return view; },
  /** Navigate to another screen (scrolls to top). */
  go(next) {
    score.closeCourseMap(); // the map never outlives a screen change
    view = next && SCREENS[next.name] ? next : { name: 'home' };
    render();
    // Soft fade only when changing screens (not on every re-render, e.g. tapping +).
    const first = appEl && appEl.firstElementChild;
    if (first) first.classList.add('is-entering');
    try { window.scrollTo(0, 0); } catch (e) { /* ignore */ }
  },
  /** Re-render the current screen (keeps scroll position). */
  rerender() {
    render();
  },
  /** Use inside render(): switch to another view instead of rendering this one. */
  redirect(next) {
    score.closeCourseMap();
    view = next && SCREENS[next.name] ? next : { name: 'home' };
    return null;
  }
};

// ---------------------------------------------------------------------------
// Rendering

function errorScreen() {
  return `
    <div class="screen">
      <div class="push-center">
        <p class="lead center">Er ging iets mis. Je gegevens zijn veilig.</p>
        <button class="btn btn-primary btn-large" data-action="error-home">Naar start</button>
      </div>
    </div>`;
}

function render() {
  if (!appEl) return;
  let html = null;
  let mod = null;
  try {
    // Screens may redirect (e.g. round no longer exists); follow at most a few times.
    for (let i = 0; i < 4 && html == null; i++) {
      mod = SCREENS[view.name] || home;
      const before = view;
      html = mod.render(ctx);
      if (view !== before) { html = null; continue; }
    }
  } catch (e) {
    console.error(e);
    html = null;
  }
  if (html == null) {
    appEl.innerHTML = errorScreen();
    return;
  }
  appEl.innerHTML = html;
  if (mod && typeof mod.after === 'function') {
    try { mod.after(ctx); } catch (e) { console.error(e); }
  }
}

// ---------------------------------------------------------------------------
// Events (delegated)

const GLOBAL_ACTIONS = {
  'error-home': () => ctx.go({ name: 'home' })
};

function runHandler(fn, ...args) {
  try {
    const res = fn(ctx, ...args);
    if (res && typeof res.catch === 'function') {
      res.catch(err => { console.error(err); });
    }
  } catch (err) {
    console.error(err);
  }
}

function bindEvents() {
  appEl.addEventListener('click', e => {
    if (isDialogOpen()) return;
    const el = e.target.closest && e.target.closest('[data-action]');
    if (!el || !appEl.contains(el) || el.disabled) return;
    const mod = SCREENS[view.name];
    const name = el.dataset.action;
    const fn = (mod && mod.actions && mod.actions[name]) || GLOBAL_ACTIONS[name];
    if (fn) runHandler(fn, el.dataset, el);
  });

  appEl.addEventListener('input', e => {
    const el = e.target;
    const mod = SCREENS[view.name];
    if (el && el.dataset && el.dataset.input && mod && typeof mod.onInput === 'function') {
      runHandler(mod.onInput, el, e);
    }
  });

  appEl.addEventListener('change', e => {
    const el = e.target;
    const mod = SCREENS[view.name];
    if (el && el.dataset && el.dataset.input && mod && typeof mod.onChange === 'function') {
      runHandler(mod.onChange, el, e);
    }
  });

  // Makes :active styles work on iOS Safari.
  document.addEventListener('touchstart', () => {}, { passive: true });
}

// ---------------------------------------------------------------------------
// Startup

function initialView() {
  const r = store.getActiveRound();
  if (r) {
    const age = Date.now() - Date.parse(r.startedAt);
    if (age < RESUME_WINDOW_MS) return { name: 'score', roundId: r.id, edit: false };
  }
  return { name: 'home' };
}

function registerServiceWorker() {
  try {
    if (!('serviceWorker' in navigator)) return;
    const reg = () => {
      try {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      } catch (e) { /* ignore */ }
    };
    if (document.readyState === 'complete') reg();
    else window.addEventListener('load', reg, { once: true });
  } catch (e) { /* ignore */ }
}

function boot() {
  store.load();
  store.onSaveError(() => {
    showToast('Opgelet: opslaan is niet gelukt. Misschien is er te weinig opslagruimte.');
  });
  store.requestPersist();
  bindEvents();
  view = initialView();
  render();
  registerServiceWorker();
}

try {
  boot();
} catch (e) {
  console.error(e);
  if (appEl) appEl.innerHTML = errorScreen();
}
