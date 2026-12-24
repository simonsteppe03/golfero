// ui.js — shared UI helpers: HTML escaping, icons, formatting, dialog, toast.

const LOCALE = 'nl-BE';

/** Escape any value for safe use in HTML text and attributes. */
export function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

// ---------------------------------------------------------------------------
// Icons: small inline SVG, thin line style, currentColor.

const svg = inner =>
  `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" ` +
  `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${inner}</svg>`;

const ICONS = {
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>'),
  chevronLeft: svg('<path d="M15 18l-6-6 6-6"/>'),
  chevronRight: svg('<path d="M9 18l6-6-6-6"/>'),
  chevronDown: svg('<path d="M6 9l6 6 6-6"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  minus: svg('<path d="M5 12h14"/>'),
  check: svg('<path d="M20 6L9 17l-5-5"/>'),
  pin: svg('<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>'),
  crown: svg('<path d="M3.5 8.5l4.3 3.9L12 5.5l4.2 6.9 4.3-3.9-1.8 9.5H5.3z" fill="currentColor" fill-opacity=".16"/><path d="M5.5 20.5h13"/><circle cx="3.5" cy="8.5" r=".6" fill="currentColor"/><circle cx="12" cy="5.5" r=".6" fill="currentColor"/><circle cx="20.5" cy="8.5" r=".6" fill="currentColor"/>'),
  cathedral: svg('<path d="M8 21v-8.5l4-4 4 4V21z" fill="currentColor" fill-opacity=".16"/><path d="M3.5 21V9.5L5.5 3.5l2 6V21M16.5 21V9.5l2-6 2 6V21M7.5 12.5l4.5-4.5 4.5 4.5M2.5 21h19"/><circle cx="12" cy="13.5" r="1.6"/><path d="M10.6 21v-2.4a1.4 1.4 0 0 1 2.8 0V21M5.5 13v2M18.5 13v2"/>'),
  map: svg('<path d="M9 4.5L3.5 6.5v13L9 17.5l6 2 5.5-2v-13L15 6.5z"/><path d="M9 4.5v13M15 6.5v13"/>'),
  card: svg('<rect x="4" y="3.5" width="16" height="17" rx="2.5"/><path d="M8 8.5h8M8 12h8M8 15.5h5"/>'),
  medal: svg('<circle cx="12" cy="14.5" r="5.5"/><path d="M8.5 10L6 3.5h4l2 4.5 2-4.5h4L15.5 10"/>'),
  measure: svg('<circle cx="5.5" cy="18.5" r="2"/><circle cx="18.5" cy="5.5" r="2"/><path d="M7.5 16.5l9-9" stroke-dasharray="1.5 2.8"/>')
};

export function icon(name, cls = '') {
  const s = ICONS[name] || '';
  return cls ? s.replace('<svg ', `<svg class="${cls}" `) : s;
}

// ---------------------------------------------------------------------------
// Formatting (nl-BE)

export function fmtDate(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  try {
    return d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' });
  } catch (e) {
    return d.toISOString().slice(0, 10);
  }
}

/** Short date, e.g. "24 dec. 2026". */
export function fmtDateShort(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  // Fixed short month names (nl-BE style), so every browser shows the same: "24 dec. 2026".
  const M = ['jan.', 'feb.', 'mrt.', 'apr.', 'mei', 'jun.', 'jul.', 'aug.', 'sep.', 'okt.', 'nov.', 'dec.'];
  return `${d.getDate()} ${M[d.getMonth()]} ${d.getFullYear()}`;
}

export function fmtTime(ms) {
  const d = new Date(ms);
  if (isNaN(d.getTime())) return '';
  try {
    return d.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
  } catch (e) {
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
}

export function fmtNum(n, decimals = 0) {
  try {
    return Number(n).toLocaleString(LOCALE, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  } catch (e) {
    return Number(n).toFixed(decimals).replace('.', ',');
  }
}

/** Km: 1 decimal below 100 km, rounded above. */
export function fmtKm(km) {
  return km < 100 ? fmtNum(km, 1) : fmtNum(Math.round(km), 0);
}

/** Relative to par: "+4", "−2" (real minus sign), "par". */
export function fmtToPar(n) {
  if (n > 0) return '+' + n;
  if (n < 0) return '\u2212' + Math.abs(n);
  return 'par';
}

/** "4, 9 en 12" */
export function joinAnd(items) {
  const list = items.map(String);
  if (list.length <= 1) return list.join('');
  return list.slice(0, -1).join(', ') + ' en ' + list[list.length - 1];
}

// ---------------------------------------------------------------------------
// Dialog (replaces alert/confirm/prompt). One at a time, bottom sheet style.
//
// showDialog({ title, text, rowButtons, buttons, input }) -> Promise
//   rowButtons / buttons: [{ label, value, kind: 'primary'|'secondary'|'danger'|'ghost' }]
//   Resolves with the value of the tapped button, or null (tap outside).
//   With `input: { value, maxLength }` it resolves { value, text } (or null).

let openDialog = null;

function closeDialog(result) {
  const root = document.getElementById('dialog-root');
  if (root) {
    root.innerHTML = '';
    root.hidden = true;
    root.onclick = null;
  }
  const d = openDialog;
  openDialog = null;
  if (d) d.resolve(result);
}

export function isDialogOpen() {
  return !!openDialog;
}

export function showDialog(opts = {}) {
  if (openDialog) closeDialog(null);
  const root = document.getElementById('dialog-root');
  if (!root) return Promise.resolve(null);

  const rowButtons = opts.rowButtons || [];
  const buttons = opts.buttons || [];
  const all = [...rowButtons, ...buttons];
  const btn = (b, i) =>
    `<button type="button" class="btn btn-${esc(b.kind || 'secondary')}" data-dlg="${i}">${esc(b.label)}</button>`;

  root.innerHTML =
    `<div class="dlg-backdrop">` +
      `<div class="dlg" role="dialog" aria-modal="true">` +
        (opts.title ? `<h2 class="dlg-title">${esc(opts.title)}</h2>` : '') +
        (opts.text ? `<p class="dlg-text">${esc(opts.text)}</p>` : '') +
        (opts.input ? `<input class="field dlg-input" type="text" autocomplete="off" autocorrect="off" spellcheck="false" maxlength="${Number(opts.input.maxLength) || 40}" value="${esc(opts.input.value || '')}">` : '') +
        (rowButtons.length ? `<div class="dlg-row">${rowButtons.map((b, i) => btn(b, i)).join('')}</div>` : '') +
        (buttons.length ? `<div class="dlg-buttons">${buttons.map((b, i) => btn(b, i + rowButtons.length)).join('')}</div>` : '') +
      `</div>` +
    `</div>`;
  root.hidden = false;

  return new Promise(resolve => {
    openDialog = { resolve };
    const inputEl = root.querySelector('.dlg-input');
    root.onclick = e => {
      if (e.target.classList && e.target.classList.contains('dlg-backdrop')) {
        closeDialog(null);
        return;
      }
      const b = e.target.closest && e.target.closest('button[data-dlg]');
      if (!b) return;
      const def = all[Number(b.dataset.dlg)];
      const value = def ? def.value : null;
      if (inputEl) closeDialog(value == null ? null : { value, text: inputEl.value });
      else closeDialog(value);
    };
    if (inputEl) {
      try { inputEl.focus(); } catch (e) { /* ignore */ }
    }
  });
}

// ---------------------------------------------------------------------------
// Toast: calm message at the top that fades out by itself.

let toastTimer = null;

export function showToast(text) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 4500);
}
