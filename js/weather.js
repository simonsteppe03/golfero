// Golfero — weer via Open-Meteo (geen API-sleutel). Pure module, gooit nooit fouten.

const CACHE_KEY = 'golfero.weather';
const FRESH_MS = 30 * 60 * 1000;      // 30 min: cache direct gebruiken
const FALLBACK_MS = 6 * 60 * 60 * 1000; // 6 uur: als noodoplossing bij fout
const TIMEOUT_MS = 6000;

function describe(code) {
  if (code === 0) return { label: 'zonnig', icon: 'sun' };
  if (code === 1) return { label: 'overwegend zonnig', icon: 'partly' };
  if (code === 2) return { label: 'licht bewolkt', icon: 'partly' };
  if (code === 3) return { label: 'bewolkt', icon: 'cloud' };
  if (code === 45 || code === 48) return { label: 'mist', icon: 'fog' };
  if (code >= 51 && code <= 57) return { label: 'motregen', icon: 'drizzle' };
  if (code >= 61 && code <= 67) return { label: 'regen', icon: 'rain' };
  if (code >= 80 && code <= 82) return { label: 'regenbuien', icon: 'rain' };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { label: 'sneeuw', icon: 'snow' };
  if (code >= 95 && code <= 99) return { label: 'onweer', icon: 'storm' };
  return { label: 'bewolkt', icon: 'cloud' };
}

function cacheKeyFor(lat, lon) {
  return `${Number(lat).toFixed(2)},${Number(lon).toFixed(2)}`;
}

function readCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return {};
    const obj = JSON.parse(raw);
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
  } catch (e) {
    return {};
  }
}

function writeCache(map) {
  try {
    // Oude items (> 6 uur) opruimen zodat de cache klein blijft.
    const now = Date.now();
    const out = {};
    for (const k of Object.keys(map)) {
      const item = map[k];
      if (item && Number.isFinite(item.fetchedAt) && now - item.fetchedAt < FALLBACK_MS) out[k] = item;
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(out));
  } catch (e) {
    /* opslag vol of niet beschikbaar: negeren */
  }
}

function validItem(item) {
  return (
    item &&
    typeof item === 'object' &&
    Number.isFinite(item.temp) &&
    Number.isFinite(item.windKmh) &&
    Number.isFinite(item.fetchedAt) &&
    typeof item.label === 'string' &&
    typeof item.icon === 'string'
  );
}

// Geeft { temp, windKmh, code, label, icon, fetchedAt } of null. Gooit nooit.
export async function getWeather(lat, lon) {
  try {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const key = cacheKeyFor(lat, lon);
    const cache = readCache();
    const cached = validItem(cache[key]) ? cache[key] : null;
    const now = Date.now();

    if (cached && now - cached.fetchedAt < FRESH_MS && cached.fetchedAt <= now) {
      return cached;
    }

    const fallback = () =>
      cached && cached.fetchedAt <= now && now - cached.fetchedAt < FALLBACK_MS ? cached : null;

    if (typeof fetch !== 'function') return fallback();

    let controller = null;
    let timer = null;
    try {
      controller = typeof AbortController === 'function' ? new AbortController() : null;

      const url =
        'https://api.open-meteo.com/v1/forecast' +
        `?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}` +
        '&current=temperature_2m,weather_code,wind_speed_10m&timezone=auto';

      const request = (async () => {
        const res = await fetch(url, controller ? { signal: controller.signal } : undefined);
        if (!res.ok) return null;
        return res.json();
      })();
      // Harde time-out, ook als fetch het abort-signaal zou negeren.
      const timeout = new Promise((resolve) => {
        timer = setTimeout(() => {
          try { if (controller) controller.abort(); } catch (e) { /* negeren */ }
          resolve(null);
        }, TIMEOUT_MS);
      });
      request.catch(() => {}); // voorkomt 'unhandled rejection' na time-out
      const json = await Promise.race([request, timeout]);
      const cur = json && json.current;
      if (!cur) return fallback();

      const temp = Number(cur.temperature_2m);
      const wind = Number(cur.wind_speed_10m); // standaard km/u bij Open-Meteo
      const code = Number(cur.weather_code);
      if (!Number.isFinite(temp) || !Number.isFinite(wind) || !Number.isFinite(code)) return fallback();

      const { label, icon } = describe(code);
      const result = {
        temp: Math.round(temp),
        windKmh: Math.round(wind),
        code,
        label,
        icon,
        fetchedAt: Date.now(),
      };
      const fresh = readCache();
      fresh[key] = result;
      writeCache(fresh);
      return result;
    } catch (e) {
      return fallback();
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  } catch (e) {
    return null;
  }
}

// Kleine lijn-iconen, 24×24, currentColor.
const ICON_PATHS = {
  sun:
    '<circle cx="12" cy="12" r="4"/>' +
    '<path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.28 5.28l1.42 1.42M17.3 17.3l1.42 1.42M5.28 18.72l1.42-1.42M17.3 6.7l1.42-1.42"/>',
  partly:
    '<path d="M9 2.5V4M2.5 9H4M4.4 4.4l1.06 1.06M13.6 4.4l-1.06 1.06"/>' +
    '<path d="M6.23 10.6A3.2 3.2 0 1 1 12.09 8.17"/>' +
    '<path d="M8 20h9a4 4 0 0 0 .5-7.97A5 5 0 0 0 8 13.5 3.25 3.25 0 0 0 8 20z"/>',
  cloud:
    '<path d="M7 19h10a4.5 4.5 0 0 0 .6-8.96A6 6 0 0 0 6.3 11.6 3.75 3.75 0 0 0 7 19z"/>',
  fog:
    '<path d="M7 14h10a4 4 0 0 0 .5-7.97A5.6 5.6 0 0 0 6.6 7.7 3.2 3.2 0 0 0 7 14z"/>' +
    '<path d="M4 17.5h16M6 21h12"/>',
  drizzle:
    '<path d="M7 14h10a4 4 0 0 0 .5-7.97A5.6 5.6 0 0 0 6.6 7.7 3.2 3.2 0 0 0 7 14z"/>' +
    '<path d="M8.5 17.25l-.5 1.25M12.5 17.25l-.5 1.25M16.5 17.25l-.5 1.25M10.5 20.25l-.5 1.25M14.5 20.25l-.5 1.25"/>',
  rain:
    '<path d="M7 14h10a4 4 0 0 0 .5-7.97A5.6 5.6 0 0 0 6.6 7.7 3.2 3.2 0 0 0 7 14z"/>' +
    '<path d="M8.5 17l-1 3M12.5 17l-1 3M16.5 17l-1 3"/>',
  snow:
    '<path d="M7 14h10a4 4 0 0 0 .5-7.97A5.6 5.6 0 0 0 6.6 7.7 3.2 3.2 0 0 0 7 14z"/>' +
    '<path d="M8 18v.01M12 18v.01M16 18v.01M10 21v.01M14 21v.01"/>',
  storm:
    '<path d="M7 14h10a4 4 0 0 0 .5-7.97A5.6 5.6 0 0 0 6.6 7.7 3.2 3.2 0 0 0 7 14z"/>' +
    '<path d="M12.5 15.5l-2 3.25h3l-2 3.25"/>',
};

export function weatherIconSvg(icon) {
  const inner = ICON_PATHS[icon] || ICON_PATHS.cloud;
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" ' +
    'fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" ' +
    'stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    inner +
    '</svg>'
  );
}
