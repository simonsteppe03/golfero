// screens/rounds.js — round history list and round detail.
// Views: { name: 'rounds' } and { name: 'roundDetail', roundId }

import * as store from '../store.js';
import * as stats from '../stats.js';
import { esc, icon, fmtDate, showDialog } from '../ui.js';
import { renderScorecard } from '../scorecard.js';

/** All rounds except the running one, newest first. */
function historyRounds() {
  const st = store.getState();
  return st.rounds
    .filter(r => r.id !== st.activeRoundId)
    .slice()
    .sort((a, b) => (Date.parse(b.startedAt) || 0) - (Date.parse(a.startedAt) || 0));
}

function scoresHtml(round) {
  const winner = stats.isMatch(round) ? stats.matchWinner(round) : null;
  return round.playerIds.map(pid => {
    const isW = winner === pid;
    return `<span class="rs ${isW ? 'is-winner' : ''}">${isW ? icon('crown', 'rs-crown') : ''}` +
      `${esc(store.playerName(pid))} ${stats.total(round, pid)}</span>`;
  }).join('<span class="rs-sep">·</span>');
}

function row(round) {
  const nine = round.holes.length !== 18 ? ` · ${round.holes.length} holes` : '';
  return `
    <button class="list-row round-row" data-action="open" data-id="${esc(round.id)}">
      <span class="lr-main">
        <span class="lr-sub">${esc(fmtDate(round.startedAt))}</span>
        <span class="lr-title">${esc(store.roundCourseName(round))}${esc(nine)}</span>
        <span class="lr-scores">${scoresHtml(round)}</span>
      </span>
      ${icon('chevronRight', 'lr-chev')}
    </button>`;
}

function renderList() {
  const list = historyRounds();
  return `
    <div class="screen">
      <header class="topbar">
        <button class="back-btn" data-action="back">${icon('chevronLeft')}<span>Terug</span></button>
      </header>
      <h1 class="page-title">Rondes</h1>
      ${list.length
        ? `<div class="list">${list.map(row).join('')}</div>`
        : `<p class="empty">Nog geen rondes gespeeld.</p>`}
    </div>`;
}

function renderDetail(ctx) {
  const round = store.getRound(ctx.view.roundId);
  if (!round) return ctx.redirect({ name: 'rounds' });
  return `
    <div class="screen">
      <header class="topbar">
        <button class="back-btn" data-action="back">${icon('chevronLeft')}<span>Terug</span></button>
      </header>
      <div>
        <h1 class="page-title">${esc(store.roundCourseName(round))}</h1>
        <p class="page-sub">${esc(fmtDate(round.startedAt))}</p>
      </div>
      ${renderScorecard(round)}
      <div class="stack">
        <button class="btn btn-secondary" data-action="edit">Scores aanpassen</button>
        <button class="btn btn-danger-outline" data-action="delete">Ronde verwijderen</button>
      </div>
    </div>`;
}

export function render(ctx) {
  return ctx.view.name === 'roundDetail' ? renderDetail(ctx) : renderList();
}

export const actions = {
  back: ctx => {
    if (ctx.view.name === 'roundDetail') ctx.go({ name: 'rounds' });
    else ctx.go({ name: 'home' });
  },
  open: (ctx, d) => {
    if (store.getRound(d.id)) ctx.go({ name: 'roundDetail', roundId: d.id });
  },
  edit: ctx => {
    const round = store.getRound(ctx.view.roundId);
    if (!round) { ctx.go({ name: 'rounds' }); return; }
    ctx.go({ name: 'score', roundId: round.id, edit: true, hole: 0 });
  },
  delete: async ctx => {
    const id = ctx.view.roundId;
    const choice = await showDialog({
      title: 'Ronde verwijderen?',
      text: 'Deze ronde wordt definitief gewist.',
      buttons: [
        { label: 'Annuleren', value: 'cancel', kind: 'primary' },
        { label: 'Verwijderen', value: 'delete', kind: 'danger' }
      ]
    });
    if (choice !== 'delete') return;
    store.deleteRound(id);
    ctx.go({ name: 'rounds' });
  }
};
