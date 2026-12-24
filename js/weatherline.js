// weatherline.js — the single weather line ("Cleydael nu · 14° · licht bewolkt · wind 12 km/u").
// Rendered empty (or from memory), filled in asynchronously. Any failure: line stays empty.

import { getWeather, weatherIconSvg } from './weather.js';
import { esc } from './ui.js';

const memo = new Map(); // key "lat,lon" -> last weather result (this session)

function keyOf(loc) {
  return loc.lat.toFixed(2) + ',' + loc.lon.toFixed(2);
}

function hasLocation(course) {
  return !!(course && course.location && isFinite(course.location.lat) && isFinite(course.location.lon));
}

// opts.withName (default true): "Cleydael nu · …"; false: "Nu · …" (course name already on screen).
function lineHtml(courseName, w, opts) {
  if (!w || !isFinite(w.temp)) return '';
  let iconHtml = '';
  try { iconHtml = weatherIconSvg(w.icon) || ''; } catch (e) { iconHtml = ''; }
  const withName = !opts || opts.withName !== false;
  // Non-breaking spaces inside each part, so the line only wraps between the "·" parts.
  // (The course name keeps normal spaces: a long holiday course name must still be able to wrap.)
  const NB = '&nbsp;';
  const keep = s => esc(s).replace(/ /g, NB);
  const parts = [withName ? esc(courseName) + NB + 'nu' : 'Nu', esc(w.temp) + '°'];
  if (w.label) parts.push(keep(w.label));
  if (isFinite(w.windKmh)) parts.push('wind' + NB + esc(w.windKmh) + NB + 'km/u');
  return `<span class="wx-icon">${iconHtml}</span><span>${parts.join(NB + '· ')}</span>`;
}

/** Placeholder element; shows the remembered value immediately when we have one. */
export function weatherSlot(id, course, opts) {
  if (!hasLocation(course)) return '';
  const w = memo.get(keyOf(course.location));
  return `<p class="wx" id="${esc(id)}">${lineHtml(course.name, w, opts)}</p>`;
}

/** Fetch and fill the slot (if it is still on screen). Never throws. */
export function fillWeather(id, course, opts) {
  if (!hasLocation(course)) return;
  let p;
  try {
    p = getWeather(course.location.lat, course.location.lon);
  } catch (e) {
    return;
  }
  Promise.resolve(p).then(w => {
    if (!w) return;
    memo.set(keyOf(course.location), w);
    const el = document.getElementById(id);
    if (el) el.innerHTML = lineHtml(course.name, w, opts);
  }).catch(() => {});
}
