// screens/settings.js — player names, own courses, backup / restore, about.
// View: { name: 'settings' }

import * as store from '../store.js';
import { esc, icon, showDialog, showToast } from '../ui.js';

const NAME_MAX = 16;

function playerField(pid) {
  const p = store.getState().players.find(x => x.id === pid);
  return `
    <label class="field-label" for="name-${pid}">Speler ${pid === 'pol' ? '1' : '2'}</label>
    <input id="name-${pid}" class="field" type="text" data-input="player-name" data-pid="${pid}"
      maxlength="${NAME_MAX}" autocomplete="off" autocorrect="off" spellcheck="false" autocapitalize="words"
      enterkeyhint="done" value="${esc(p ? p.name : store.DEFAULT_NAMES[pid])}">`;
}

function courseRow(c) {
  return `
    <div class="set-row">
      <span class="set-name">${esc(c.name)}</span>
      <span class="set-actions">
        <button class="btn btn-secondary btn-small" data-action="rename-course" data-id="${esc(c.id)}">Hernoemen</button>
        <button class="btn btn-secondary btn-small" data-action="delete-course" data-id="${esc(c.id)}">Verwijderen</button>
      </span>
    </div>`;
}

export function render() {
  const courses = store.getState().customCourses;
  return `
    <div class="screen">
      <header class="topbar">
        <button class="back-btn" data-action="back">${icon('chevronLeft')}<span>Terug</span></button>
      </header>
      <h1 class="page-title">Instellingen</h1>

      <h2 class="section-title">Spelers</h2>
      <div class="card form-card">
        ${playerField('pol')}
        ${playerField('lili')}
      </div>

      <h2 class="section-title">Eigen banen</h2>
      <div class="card">
        ${courses.length ? courses.map(courseRow).join('') : `<p class="empty-inline">Nog geen eigen banen.</p>`}
      </div>

      <h2 class="section-title">Back-up</h2>
      <div class="stack">
        <button class="btn btn-secondary" data-action="backup">Back-up maken</button>
        <label class="btn btn-secondary" for="restore-file">Back-up terugzetten</label>
        <input type="file" id="restore-file" class="visually-hidden" data-input="restore-file" tabindex="-1">
      </div>

      <p class="about">Golfero — versie 1.0</p>
    </div>`;
}

/** Live update of player names (saved on every keystroke). */
export function onInput(ctx, el) {
  if (el.dataset.input !== 'player-name') return;
  const p = store.getState().players.find(x => x.id === el.dataset.pid);
  if (!p) return;
  const name = el.value.trim().slice(0, NAME_MAX);
  p.name = name || store.DEFAULT_NAMES[p.id];
  store.save();
}

export function onChange(ctx, el) {
  if (el.dataset.input === 'player-name') {
    // On leaving the field: show the name as stored (trimmed / default when empty).
    const p = store.getState().players.find(x => x.id === el.dataset.pid);
    if (p) el.value = p.name;
    return;
  }
  if (el.dataset.input === 'restore-file') {
    const file = el.files && el.files[0];
    el.value = ''; // allow choosing the same file again later
    if (file) restoreFrom(ctx, file);
  }
}

async function readFileText(file) {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(r.error);
    r.readAsText(file);
  });
}

async function restoreFrom(ctx, file) {
  let next = null;
  try {
    next = store.parseBackup(await readFileText(file));
  } catch (e) {
    next = null;
  }
  if (!next) {
    await showDialog({
      title: 'Geen geldige back-up',
      text: 'Dit bestand is geen Golfero-back-up.',
      buttons: [{ label: 'OK', value: 'ok', kind: 'primary' }]
    });
    return;
  }
  const choice = await showDialog({
    title: 'Back-up terugzetten?',
    text: 'Dit vervangt alle huidige gegevens.',
    buttons: [
      { label: 'Annuleren', value: 'cancel', kind: 'primary' },
      { label: 'Vervangen', value: 'replace', kind: 'danger' }
    ]
  });
  if (choice !== 'replace') return;
  store.replaceState(next);
  ctx.go({ name: 'home' });
  showToast('Back-up teruggezet.');
}

function backupFileName() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `golfero-backup-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;
}

function download(json, name) {
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export const actions = {
  back: ctx => ctx.go({ name: 'home' }),

  'rename-course': async (ctx, d) => {
    const course = store.getState().customCourses.find(c => c.id === d.id);
    if (!course) return;
    const res = await showDialog({
      title: 'Baan hernoemen',
      input: { value: course.name, maxLength: 40 },
      buttons: [
        { label: 'Opslaan', value: 'save', kind: 'primary' },
        { label: 'Annuleren', value: null, kind: 'ghost' }
      ]
    });
    if (!res || res.value !== 'save') return;
    const name = String(res.text || '').trim();
    if (!name) return;
    course.name = name;
    store.save();
    ctx.rerender();
  },

  'delete-course': async (ctx, d) => {
    const st = store.getState();
    const course = st.customCourses.find(c => c.id === d.id);
    if (!course) return;
    const choice = await showDialog({
      title: 'Baan verwijderen?',
      text: `${course.name} wordt verwijderd. Gespeelde rondes blijven bewaard.`,
      buttons: [
        { label: 'Annuleren', value: 'cancel', kind: 'primary' },
        { label: 'Verwijderen', value: 'delete', kind: 'danger' }
      ]
    });
    if (choice !== 'delete') return;
    st.customCourses = st.customCourses.filter(c => c.id !== d.id);
    store.save();
    ctx.rerender();
  },

  backup: async () => {
    const json = store.exportBackup();
    const name = backupFileName();
    try {
      if (typeof File === 'function' && navigator.canShare && navigator.share) {
        const file = new File([json], name, { type: 'application/json' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: 'Golfero back-up' });
          return;
        }
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return; // user closed the share sheet
    }
    try {
      download(json, name);
    } catch (e) {
      showToast('Back-up maken is niet gelukt.');
    }
  }
  // "Back-up terugzetten" is a <label> for the file input; the choice arrives in onChange().
};
