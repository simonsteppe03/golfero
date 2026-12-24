// screens/records.js — records: per course, personal, honours list, milestones.
// Calm sections; only shows what exists.

import * as store from '../store.js';
import * as stats from '../stats.js';
import { esc, icon, fmtDate } from '../ui.js';

const PIDS = store.PLAYER_IDS;

function bestLine(label, best) {
  if (!best) return '';
  const parts = PIDS.filter(pid => best[pid]).map(pid => `${esc(store.playerName(pid))} ${best[pid].total}`);
  if (!parts.length) return '';
  return `<div class="kv"><span class="kv-k">${label}</span><span class="kv-v">${parts.join(' · ')}</span></div>`;
}

function courseSection(list) {
  if (!list.length) return '';
  const cards = list.map(c => {
    const course = store.getCourse(c.courseId);
    const name = (course && course.name) || c.courseName;
    const s = c.standing;
    const standing = s.played
      ? `<p class="rec-standing"><span>${esc(store.playerName('pol'))}</span> <b>${s.pol}</b> – <b>${s.lili}</b> <span>${esc(store.playerName('lili'))}</span></p>`
      : '';
    return `
      <div class="card rec-card">
        <p class="rec-title">${esc(name)}</p>
        ${standing}
        ${bestLine('Beste 18 holes', c.best[18])}
        ${bestLine('Beste 9 holes', c.best[9])}
      </div>`;
  }).join('');
  return `<h2 class="section-title">Per baan</h2>${cards}`;
}

function personalSection(rounds) {
  const cards = PIDS.map(pid => {
    const p = stats.personalStats(rounds, pid);
    if (!p.rounds) return '';
    const kv = (k, v) => `<div class="kv"><span class="kv-k">${k}</span><span class="kv-v">${v}</span></div>`;
    return `
      <div class="card rec-card">
        <p class="rec-title">${esc(store.playerName(pid))}</p>
        ${kv('Rondes', p.rounds)}
        ${p.best[18] ? kv('Beste ronde 18 holes', p.best[18].total) : ''}
        ${p.best[9] ? kv('Beste ronde 9 holes', p.best[9].total) : ''}
        ${kv('Birdies (en beter)', p.birdies)}
        ${kv('Pars', p.pars)}
      </div>`;
  }).join('');
  return cards.trim() ? `<h2 class="section-title">Persoonlijk</h2>${cards}` : '';
}

function honoursSection(rounds) {
  const list = stats.seasonHonours(rounds);
  if (!list.length) return '';
  const nowKey = stats.seasonOfDate(new Date()).key;
  // Row: season (+ small "tot nu toe") on the left, winner (cathedral + name) or "Gelijke stand" on the right.
  const rows = list.map(h => {
    const left =
      `<span class="hon-year"><span>${esc(h.season.title)}</span>` +
      (h.season.key === nowKey ? `<span class="hon-sofar">tot nu toe</span>` : '') +
      `</span>`;
    const right = h.champion
      ? `<span class="hon-name"><span class="hon-crown">${icon('cathedral')}</span>${esc(store.playerName(h.champion))}</span>`
      : `<span class="hon-name hon-tie">Gelijke stand</span>`;
    return `<li class="hon-row">${left}${right}</li>`;
  }).join('');
  return `<h2 class="section-title">Erelijst</h2><ul class="card plain-list">${rows}</ul>`;
}

function milestoneText(m) {
  const name = m.pid ? store.playerName(m.pid) : '';
  switch (m.type) {
    case 'firstBirdie': return `Eerste birdie — ${name}`;
    case 'under': return `Eerste ronde onder de ${m.value} — ${name}`;
    case 'roundsTogether': return `${m.value} rondes samen`;
    case 'kmTogether': return `${m.value} km samen gewandeld`;
    default: return '';
  }
}

function milestoneSection(rounds) {
  const list = stats.milestones(rounds, PIDS).filter(m => milestoneText(m));
  if (!list.length) return '';
  const rows = list.map(m =>
    `<li class="ms-row"><span>${esc(milestoneText(m))}</span><span class="ms-date">${esc(fmtDate(m.date))}</span></li>`
  ).join('');
  return `<h2 class="section-title">Mijlpalen</h2><ul class="card plain-list">${rows}</ul>`;
}

export function render() {
  const rounds = store.getState().rounds;
  const body =
    courseSection(stats.courseRecords(rounds)) +
    personalSection(rounds) +
    honoursSection(rounds) +
    milestoneSection(rounds);
  return `
    <div class="screen">
      <header class="topbar">
        <button class="back-btn" data-action="back">${icon('chevronLeft')}<span>Terug</span></button>
      </header>
      <h1 class="page-title">Records</h1>
      ${body.trim() ? body : `<p class="empty">Nog geen records. Speel eerst een ronde.</p>`}
    </div>`;
}

export const actions = {
  back: ctx => ctx.go({ name: 'home' })
};
