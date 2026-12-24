// screens/home.js — start screen: running round, champion card, new round, weather, km, nav.

import * as store from '../store.js';
import * as stats from '../stats.js';
import { esc, icon, fmtKm } from '../ui.js';
import { weatherSlot, fillWeather } from '../weatherline.js';
import { BUILTIN_COURSES } from '../courses.js';
import { askAboutActiveRound } from './newround.js';

const homeCourse = () => BUILTIN_COURSES[0] || null;

function activeCard(round) {
  if (!round) return '';
  const h = round.holes[round.current] || round.holes[0];
  return `
    <section class="card active-card">
      <p class="active-label">Ronde bezig — ${esc(store.roundCourseName(round))} · hole ${esc(h ? h.n : 1)}</p>
      <button class="btn btn-primary btn-large" data-action="resume">Verder spelen</button>
    </section>`;
}

function championCard(rounds) {
  const season = stats.seasonOfDate(new Date());
  const anyMatch = stats.matchesChrono(rounds).length > 0;
  const label = `<p class="champ-label">${esc(season.title)}</p>`;

  if (!anyMatch) {
    return `
      <section class="card champ">
        ${label}
        <p class="champ-empty">Speel jullie eerste ronde om de strijd te openen</p>
      </section>`;
  }

  const s = stats.seasonStanding(rounds, season.key);
  const lead = stats.leader(s);
  const streak = stats.currentStreak(rounds);
  const pol = esc(store.playerName('pol'));
  const lili = esc(store.playerName('lili'));

  return `
    <section class="card champ">
      ${label}
      ${lead
        ? `<div class="champ-crown">${icon('cathedral')}</div><p class="champ-name">${esc(store.playerName(lead))}</p>`
        : `<p class="champ-name champ-tie">Gelijke stand</p>`}
      <p class="champ-score">
        <span class="cs-name">${pol}</span>
        <span class="cs-num">${s.pol}</span>
        <span class="cs-dash">–</span>
        <span class="cs-num">${s.lili}</span>
        <span class="cs-name">${lili}</span>
      </p>
      ${streak && streak.count >= 2
        ? `<p class="champ-streak">${esc(store.playerName(streak.pid))} won ${streak.count} keer op rij</p>`
        : ''}
    </section>`;
}

function kmLine(rounds) {
  const km = stats.togetherKm(rounds);
  if (!(km > 0)) return '';
  const cmp = stats.kmComparison(km);
  let text = `Samen al ${fmtKm(km)} km gewandeld`;
  if (cmp) text += cmp.earth ? ' — ongeveer een rondje om de aarde' : ` — ongeveer van Aartselaar naar ${cmp.name}`;
  return `<p class="info-line">${esc(text)}</p>`;
}

export function render(ctx) {
  const st = store.getState();
  const active = store.getActiveRound();
  return `
    <div class="screen home">
      <header class="topbar">
        <span class="brand">Golfero</span>
        <button class="icon-btn" data-action="settings" aria-label="Instellingen">${icon('gear')}</button>
      </header>
      ${activeCard(active)}
      ${championCard(st.rounds)}
      <button class="btn ${active ? 'btn-secondary' : 'btn-primary'} btn-large" data-action="new-round">Nieuwe ronde</button>
      ${weatherSlot('wx-home', homeCourse())}
      ${kmLine(st.rounds)}
      <nav class="home-nav">
        <button class="nav-btn" data-action="rounds">${icon('card')}<span>Rondes</span></button>
        <button class="nav-btn" data-action="records">${icon('medal')}<span>Records</span></button>
        <button class="nav-btn" data-action="measure">${icon('measure')}<span>Meten</span></button>
      </nav>
    </div>`;
}

export function after() {
  fillWeather('wx-home', homeCourse());
}

export const actions = {
  settings: ctx => ctx.go({ name: 'settings' }),
  rounds: ctx => ctx.go({ name: 'rounds' }),
  records: ctx => ctx.go({ name: 'records' }),
  measure: ctx => ctx.go({ name: 'measure' }),
  resume: ctx => {
    const r = store.getActiveRound();
    if (r) ctx.go({ name: 'score', roundId: r.id, edit: false });
    else ctx.rerender();
  },
  'new-round': async ctx => {
    // Only one running round: ask first.
    if (store.getActiveRound()) {
      const ok = await askAboutActiveRound(ctx);
      if (!ok) return;
    }
    // They only play Cleydael: go straight to holes + players (no course choice).
    const home = homeCourse();
    ctx.go({ name: 'new', courseId: home ? home.id : null, part: 'all', players: { pol: true, lili: true } });
  }
};
