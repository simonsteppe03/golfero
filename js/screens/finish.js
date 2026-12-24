// screens/finish.js — end of round: winner, scores, highlights, km, back to start.
// View: { name: 'finish', roundId, celebrate }

import * as store from '../store.js';
import * as stats from '../stats.js';
import { esc, icon, fmtToPar, fmtKm } from '../ui.js';

function winnerOf(round) {
  // Only a complete match with both players has a winner or a draw.
  if (!stats.isMatch(round)) return { kind: 'done' };
  const w = stats.matchWinner(round);
  return w ? { kind: 'win', pid: w } : { kind: 'draw' };
}

function highlightText(h, round) {
  const name = store.playerName(h.pid);
  if (h.type === 'courseRecord') return `Nieuw baanrecord voor ${name}: ${h.total}`;
  if (h.type === 'firstBirdie') return `Eerste birdie ooit voor ${name}`;
  if (h.type === 'takesLead') return `${name} neemt de leiding voor de ${stats.seasonOf(round).name.toLowerCase()}kathedraal`;
  return '';
}

export function render(ctx) {
  const round = store.getRound(ctx.view.roundId);
  if (!round) return ctx.redirect({ name: 'home' });
  const res = winnerOf(round);

  let headline;
  if (res.kind === 'win') {
    headline = `<div class="finish-crown">${icon('crown')}</div><h1 class="finish-title">${esc(store.playerName(res.pid))} wint</h1>`;
  } else if (res.kind === 'draw') {
    headline = `<h1 class="finish-title">Gelijkspel</h1>`;
  } else {
    headline = `<h1 class="finish-title">Ronde klaar</h1>`;
  }

  const cols = round.playerIds.map(pid => `
    <div class="fs-col ${res.kind === 'win' && res.pid === pid ? 'is-winner' : ''}">
      <p class="fs-name">${esc(store.playerName(pid))}</p>
      <p class="fs-total">${stats.total(round, pid)}</p>
      <p class="fs-par">${esc(fmtToPar(stats.toPar(round, pid)))}</p>
    </div>`).join('');

  const highlights = stats.roundHighlights(store.getState().rounds, round.id)
    .map(h => highlightText(h, round)).filter(Boolean);

  const km = stats.roundWalkMeters(round) / 1000;
  const kmText = km > 0
    ? (round.playerIds.length >= 2
      ? `Vandaag samen ongeveer ${fmtKm(km)} km gewandeld`
      : `Vandaag ongeveer ${fmtKm(km)} km gewandeld`)
    : '';

  return `
    <div class="screen finish">
      <div class="finish-head">${headline}</div>
      <div class="card finish-scores">${cols}</div>
      ${highlights.length ? `<ul class="highlights">${highlights.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      ${kmText ? `<p class="info-line center">${esc(kmText)}</p>` : ''}
      <div class="push-bottom">
        <button class="btn btn-primary btn-large" data-action="home">Naar start</button>
      </div>
    </div>`;
}

/** Short, calm celebration: a few gold particles falling softly (~1.5 s), only for a winner. */
function celebrate() {
  try {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  } catch (e) { /* ignore */ }
  const layer = document.createElement('div');
  layer.className = 'confetti';
  layer.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 18; i++) {
    const p = document.createElement('i');
    const size = 4 + Math.random() * 4;
    p.style.left = (5 + Math.random() * 90) + '%';
    p.style.width = p.style.height = size.toFixed(1) + 'px';
    p.style.animationDelay = (Math.random() * 0.35).toFixed(2) + 's';
    p.style.animationDuration = (1.1 + Math.random() * 0.4).toFixed(2) + 's';
    p.style.setProperty('--dx', ((Math.random() - 0.5) * 60).toFixed(0) + 'px');
    layer.appendChild(p);
  }
  document.body.appendChild(layer);
  setTimeout(() => { try { layer.remove(); } catch (e) { /* ignore */ } }, 2100);
}

export function after(ctx) {
  const v = ctx.view;
  if (!v.celebrate) return;
  v.celebrate = false; // only once
  const round = store.getRound(v.roundId);
  if (round && winnerOf(round).kind === 'win') celebrate();
}

export const actions = {
  home: ctx => ctx.go({ name: 'home' })
};
