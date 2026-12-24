// screens/addcourse.js — add an own course (holiday): name, 9 or 18 holes, optional location.
// View: { name: 'addCourse', draft: { name, size, location }, locating, locMsg, error }

import * as store from '../store.js';
import { esc, icon } from '../ui.js';
import { getBestPosition } from '../geo.js';
import { gpsErrorText } from './measure.js';

export function render(ctx) {
  const v = ctx.view;
  if (!v.draft) v.draft = { name: '', size: 18, location: null };
  const d = v.draft;
  const sizeBtn = n => {
    const on = d.size === n;
    return `<button class="choice ${on ? 'is-on' : ''}" data-action="size" data-size="${n}" aria-pressed="${on}">` +
      `<span>${n} holes</span>${on ? icon('check', 'choice-check') : ''}</button>`;
  };

  let locHtml;
  if (v.locating) {
    locHtml = `<p class="muted-line">Bezig met zoeken naar GPS…</p>`;
  } else if (d.location) {
    locHtml = `<p class="ok-line">${icon('check')}<span>Locatie opgeslagen</span></p>`;
  } else {
    locHtml = `<button class="btn btn-ghost btn-inline" data-action="locate">${icon('pin')}<span>Locatie van deze baan opslaan</span></button>`;
  }

  return `
    <div class="screen">
      <header class="topbar">
        <button class="back-btn" data-action="back">${icon('chevronLeft')}<span>Terug</span></button>
      </header>
      <h1 class="page-title">Andere baan</h1>
      <label class="field-label" for="course-name">Naam</label>
      <input id="course-name" class="field" type="text" data-input="course-name" maxlength="40"
        autocomplete="off" autocorrect="off" spellcheck="false" autocapitalize="words" enterkeyhint="done"
        value="${esc(d.name)}">
      ${v.error ? `<p class="error-line">${esc(v.error)}</p>` : ''}
      <div class="choices-pair">
        ${sizeBtn(9)}
        ${sizeBtn(18)}
      </div>
      <div class="loc-area">
        ${locHtml}
        ${v.locMsg ? `<p class="error-line">${esc(v.locMsg)}</p>` : ''}
      </div>
      <div class="push-bottom">
        <button class="btn btn-primary btn-large" data-action="save-course">Opslaan</button>
      </div>
    </div>`;
}

export function onInput(ctx, el) {
  if (el.dataset.input === 'course-name' && ctx.view.draft) {
    ctx.view.draft.name = el.value;
  }
}

export const actions = {
  back: ctx => ctx.go({ name: 'new', courseId: null, part: 'all', players: { pol: true, lili: true } }),
  size: (ctx, d) => {
    const n = Number(d.size);
    if (n !== 9 && n !== 18) return;
    ctx.view.draft.size = n;
    ctx.rerender();
  },
  locate: async ctx => {
    const v = ctx.view;
    if (v.locating) return;
    v.locating = true;
    v.locMsg = '';
    ctx.rerender();
    try {
      // Only for the weather: a rough fix is enough.
      const pos = await getBestPosition({ maxWaitMs: 12000, goodAccuracy: 100 });
      if (pos && isFinite(pos.lat) && isFinite(pos.lon)) {
        v.draft.location = { lat: pos.lat, lon: pos.lon };
      } else {
        v.locMsg = gpsErrorText('unavailable');
      }
    } catch (e) {
      v.locMsg = gpsErrorText(e && e.code);
    }
    v.locating = false;
    if (ctx.view === v) ctx.rerender();
  },
  'save-course': ctx => {
    const v = ctx.view;
    const d = v.draft;
    const name = String(d.name || '').trim();
    if (!name) {
      v.error = 'Geef de baan een naam.';
      ctx.rerender();
      return;
    }
    const size = d.size === 9 ? 9 : 18;
    const course = {
      id: store.newId('c'),
      name,
      holes: Array.from({ length: size }, (_, i) => ({ n: i + 1, par: 4 }))
    };
    if (d.location) course.location = { lat: d.location.lat, lon: d.location.lon };
    store.getState().customCourses.push(course);
    store.save();
    ctx.go({ name: 'new', courseId: course.id, part: 'all', players: { pol: true, lili: true } });
  }
};
