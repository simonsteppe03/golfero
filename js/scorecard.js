// scorecard.js — scorecard table (used in the score screen menu and in round history).
// Shows stored scores only ("–" = not filled in). 18 holes: Uit / In / Totaal; otherwise Totaal.

import * as store from './store.js';
import { hasScore, playerScores, sumPar } from './stats.js';
import { esc } from './ui.js';

function sumRange(arr, from, to) {
  let s = 0;
  let any = false;
  for (let i = from; i < to; i++) {
    if (hasScore(arr[i])) { s += arr[i]; any = true; }
  }
  return any ? s : '–';
}

export function renderScorecard(round, { tappable = false, currentIdx = -1 } = {}) {
  const pids = round.playerIds || [];
  const holes = round.holes || [];
  const scores = pids.map(pid => playerScores(round, pid));

  const head =
    `<tr><th>Hole</th><th>Par</th>${pids.map(p => `<th>${esc(store.playerName(p))}</th>`).join('')}</tr>`;

  const sumRow = (label, from, to) =>
    `<tr class="sc-sum"><td>${label}</td><td>${sumPar(holes.slice(from, to))}</td>` +
    scores.map(arr => `<td>${sumRange(arr, from, to)}</td>`).join('') + `</tr>`;

  let body = '';
  holes.forEach((h, i) => {
    const attrs = tappable ? ` data-action="card-hole" data-i="${i}"` : '';
    const cls = i === currentIdx ? ' class="is-current"' : '';
    body += `<tr${cls}${attrs}><td>${h.n}</td><td>${h.par}</td>` +
      scores.map(arr => `<td>${hasScore(arr[i]) ? arr[i] : '–'}</td>`).join('') + `</tr>`;
    if (holes.length === 18 && i === 8) body += sumRow('Uit', 0, 9);
    if (holes.length === 18 && i === 17) body += sumRow('In', 9, 18);
  });
  body += sumRow('Totaal', 0, holes.length).replace('class="sc-sum"', 'class="sc-sum sc-total"');

  return `<div class="card sc-wrap"><table class="scorecard${tappable ? ' is-tappable' : ''}">` +
    `<thead>${head}</thead><tbody>${body}</tbody></table></div>`;
}
