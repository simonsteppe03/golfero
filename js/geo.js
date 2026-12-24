// Golfero — GPS en afstand. Pure module, geen afhankelijkheden.

const EARTH_RADIUS_M = 6371008.8;

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

// Haversine-afstand in meter tussen a en b ({lat, lon}).
export function distanceMeters(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  return EARTH_RADIUS_M * c;
}

function geoError(code, message) {
  const err = new Error(message || code);
  err.code = code;
  return err;
}

const POSITION_ERROR_CODES = { 1: 'denied', 2: 'unavailable', 3: 'timeout' };

// Beste GPS-meting binnen maxWaitMs. Resolve zodra accuracy <= goodAccuracy,
// anders na maxWaitMs met de beste meting tot dan toe.
// Reject met Error.code: 'denied' | 'unavailable' | 'timeout' | 'unsupported'.
export function getBestPosition({ maxWaitMs = 12000, goodAccuracy = 10 } = {}) {
  return new Promise((resolve, reject) => {
    const geo = typeof navigator !== 'undefined' ? navigator.geolocation : undefined;
    if (!geo || typeof geo.watchPosition !== 'function') {
      reject(geoError('unsupported', 'Geolocation wordt niet ondersteund'));
      return;
    }

    let done = false;
    let watchId = null;
    let timer = null;
    let best = null;

    function cleanup() {
      if (watchId !== null) {
        try { geo.clearWatch(watchId); } catch (e) { /* negeren */ }
        watchId = null;
      }
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    }

    function finishOk(pos) {
      if (done) return;
      done = true;
      cleanup();
      resolve(pos);
    }

    function finishErr(err) {
      if (done) return;
      done = true;
      cleanup();
      reject(err);
    }

    function onPosition(p) {
      if (done || !p || !p.coords) return;
      const c = p.coords;
      if (!Number.isFinite(c.latitude) || !Number.isFinite(c.longitude)) return;
      const accuracy = Number.isFinite(c.accuracy) ? c.accuracy : Infinity;
      const reading = {
        lat: c.latitude,
        lon: c.longitude,
        accuracy,
        t: Number.isFinite(p.timestamp) ? p.timestamp : Date.now(),
      };
      if (!best || reading.accuracy < best.accuracy) best = reading;
      if (best.accuracy <= goodAccuracy) finishOk(best);
    }

    function onError(e) {
      if (done) return;
      const code = POSITION_ERROR_CODES[e && e.code] || 'unavailable';
      // Toestemming geweigerd: meteen stoppen.
      if (code === 'denied') {
        finishErr(geoError('denied', e && e.message));
        return;
      }
      // Andere fouten: als we al een meting hebben, die gebruiken; anders stoppen.
      if (best) finishOk(best);
      else finishErr(geoError(code, e && e.message));
    }

    timer = setTimeout(() => {
      if (best) finishOk(best);
      else finishErr(geoError('timeout', 'Geen GPS-meting binnen de tijd'));
    }, maxWaitMs);

    try {
      watchId = geo.watchPosition(onPosition, onError, {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: maxWaitMs,
      });
      // Als er synchroon al afgerond werd, watch alsnog opruimen.
      if (done && watchId !== null) {
        try { geo.clearWatch(watchId); } catch (e) { /* negeren */ }
        watchId = null;
      }
    } catch (e) {
      finishErr(geoError('unavailable', e && e.message));
    }
  });
}
