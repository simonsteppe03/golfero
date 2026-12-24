// screens/measure.js — distance measuring with two GPS points.
// The start point is stored in state.measure, so screen-off / app switch / app kill is fine.
// View: { name: 'measure', fromRoundId?, busy, result: { meters, accuracy } | null, error }
//   fromRoundId: set when opened from the score screen menu -> back button "Terug naar hole N".

import * as store from '../store.js';
import { esc, icon, fmtTime, fmtNum } from '../ui.js';
import { getBestPosition, distanceMeters } from '../geo.js';

const MAX_AGE_MS = 2 * 60 * 60 * 1000; // start point older than 2 hours: set a new one

/** Plain-language GPS error text for a geo.js error code. */
export function gpsErrorText(code) {
  switch (code) {
    case 'denied':
      return 'Golfero mag je locatie niet gebruiken. Ga naar Instellingen › Privacy › Locatievoorzieningen › Safari-websites › Bij gebruik van de app.';
    case 'timeout':
      return 'Het duurde te lang om je locatie te vinden. Probeer het opnieuw.';
    case 'unsupported':
      return 'Deze iPhone kan hier geen locatie bepalen.';
    case 'unavailable':
    default:
      return 'Geen GPS-signaal gevonden. Probeer het opnieuw, liefst in open veld.';
  }
}

/**
 * The running round this screen was opened from (view.fromRoundId, in memory only), or null.
 * Null when opened from home, or when that round is no longer running.
 */
function originRound(v) {
  if (!v || !v.fromRoundId) return null;
  const r = store.getActiveRound();
  return r && r.id === v.fromRoundId ? r : null;
}

/** Current start point, or null. Clears an expired one. */
function startPoint() {
  const st = store.getState();
  const m = st.measure;
  if (!m) return null;
  if (!isFinite(m.t) || Date.now() - m.t > MAX_AGE_MS || m.t > Date.now() + 60000) {
    st.measure = null;
    store.save();
    return null;
  }
  return m;
}

export function render(ctx) {
  const v = ctx.view;
  const start = startPoint();
  let body;

  if (!start) {
    body = `
      <div class="measure-main">
        ${v.busy
          ? `<p class="busy-line">Bezig met zoeken naar GPS…</p>`
          : `<button class="btn btn-primary btn-large" data-action="set-start">Startpunt vastleggen</button>`}
      </div>`;
  } else {
    const result = v.result
      ? `<div class="measure-result">
           <p class="mr-dist">${esc(fmtNum(v.result.meters))} m</p>
           <p class="mr-acc">nauwkeurigheid ± ${esc(fmtNum(v.result.accuracy))} m</p>
         </div>`
      : '';
    body = `
      <p class="ok-line">${icon('check')}<span>Startpunt vastgelegd om ${esc(fmtTime(start.t))}</span></p>
      ${result}
      <div class="measure-main">
        ${v.busy
          ? `<p class="busy-line">Bezig met zoeken naar GPS…</p>`
          : `<button class="btn btn-primary btn-large" data-action="measure-now">Meet afstand</button>
             <button class="btn btn-secondary" data-action="new-start">Nieuw startpunt</button>`}
      </div>`;
  }

  const round = originRound(v);
  const backLabel = round ? `Terug naar hole ${round.holes[round.current] ? round.holes[round.current].n : 1}` : 'Terug';

  return `
    <div class="screen">
      <header class="topbar">
        <button class="back-btn" data-action="back">${icon('chevronLeft')}<span>${esc(backLabel)}</span></button>
      </header>
      <h1 class="page-title">Meten</h1>
      <p class="lead">Leg je startpunt vast, wandel naar je bal en meet.</p>
      ${body}
      ${v.error ? `<p class="error-line">${esc(v.error)}</p>` : ''}
    </div>`;
}

/** Get a GPS fix and either store it as start point or measure the distance to it. */
async function locate(ctx, kind) {
  const v = ctx.view;
  if (v.busy) return;
  v.busy = true;
  v.error = null;
  if (kind === 'start') v.result = null;
  ctx.rerender();
  try {
    const pos = await getBestPosition();
    if (!pos || !isFinite(pos.lat) || !isFinite(pos.lon)) throw Object.assign(new Error('no fix'), { code: 'unavailable' });
    const acc = isFinite(pos.accuracy) ? pos.accuracy : null;
    const st = store.getState();
    if (kind === 'start') {
      st.measure = { lat: pos.lat, lon: pos.lon, accuracy: acc, t: Date.now() };
      store.save();
    } else {
      const start = startPoint();
      if (start) {
        const meters = Math.round(distanceMeters(start, pos));
        const a1 = isFinite(start.accuracy) ? start.accuracy : 0;
        const a2 = acc || 0;
        v.result = { meters, accuracy: Math.max(1, Math.round(Math.sqrt(a1 * a1 + a2 * a2))) };
      }
    }
  } catch (e) {
    v.error = gpsErrorText(e && e.code);
  }
  v.busy = false;
  if (ctx.view === v) ctx.rerender();
}

export const actions = {
  back: ctx => {
    // Opened from a running round: back to the score screen (round.current = same hole).
    const round = originRound(ctx.view);
    if (round) ctx.go({ name: 'score', roundId: round.id, edit: false });
    else ctx.go({ name: 'home' });
  },
  'set-start': ctx => locate(ctx, 'start'),
  'measure-now': ctx => locate(ctx, 'measure'),
  'new-start': ctx => {
    const st = store.getState();
    st.measure = null;
    store.save();
    ctx.view.result = null;
    locate(ctx, 'start');
  }
};
