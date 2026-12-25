// Locations: the offline bus-stop list, address search and driving times.
let db = null, loading = null;

export function loadStops(url = 'data/stops.json') {
  return loading ??= fetch(url).then(r => { if (!r.ok) throw new Error('stops ' + r.status); return r.json(); })
    .then(useStops).catch(e => { loading = null; throw e; });
}

export function useStops(raw) {
  const byCode = new Map(), byCity = new Map();
  for (const [code, name, street, c, lat, lng] of raw.stops) {
    const s = { code: String(code), name, street, city: raw.cities[c], lat: lat / 1e5, lng: lng / 1e5 };
    s.key = norm(name + ' ' + s.city);
    byCode.set(s.code, s);
    const k = cityKey(s.city);
    if (!byCity.has(k)) byCity.set(k, { name: s.city, stops: [] });
    byCity.get(k).stops.push(s);
  }
  db = { byCode, byCity, all: [...byCode.values()], date: raw.date };
  return db;
}
export const stopsDate = () => db?.date ?? '';
export const cityNames = () => db ? [...db.byCity.values()].filter(c => c.name).sort((a, b) => b.stops.length - a.stops.length).map(c => c.name) : [];

export const norm = s => String(s ?? '').replace(/["'׳״`.]/g, '').replace(/[-–/,\\()]+/g, ' ').replace(/יי/g, 'י').replace(/\s+/g, ' ').trim();
export const cityKey = s => { const k = norm(s); return k === 'תל אביב' || k === 'תא' ? 'תל אביב יפו' : k; };
export const findByCode = code => db?.byCode.get(String(code)) ?? null;

export function searchStops(q, city, limit = 12) {
  if (!db) return [];
  const t = norm(q);
  if (!t) return [];
  if (/^\d+$/.test(t)) return db.all.filter(s => s.code.startsWith(t)).slice(0, limit);
  if (t.length < 2) return [];
  const words = t.split(' '), home = cityKey(city);
  return db.all.filter(s => words.every(w => s.key.includes(w)))
    .map(s => [s, (cityKey(s.city) === home ? 4 : 0) + (s.key.startsWith(t) ? 2 : 0)])
    .sort((a, b) => b[1] - a[1]).slice(0, limit).map(x => x[0]);
}

/** Splits "street 12, city" and recognises a city written without a comma. */
export function splitAddress(text, fallbackCity) {
  const parts = String(text).split(',').map(s => s.trim()).filter(Boolean);
  for (let i = parts.length - 1; i > 0; i--) {
    const c = db?.byCity.get(cityKey(parts[i]));
    if (c) return { street: parts.slice(0, i).join(' '), city: c.name };
  }
  const words = parts.join(' ').split(' ');
  for (let n = Math.min(3, words.length - 1); n > 0; n--) {
    const c = db?.byCity.get(cityKey(words.slice(-n).join(' ')));
    // "הרצל 5 חיפה" has a number before the city; "רחוב ירושלים" alone does not name one
    if (c && /\d/.test(words[words.length - n - 1])) return { street: words.slice(0, -n).join(' '), city: c.name };
  }
  return { street: parts.join(' '), city: fallbackCity || '' };
}

const streetParts = s => {
  const m = norm(s).replace(/^(רחוב|רח|שדרות|שד)\s+/, '').match(/^(.*?)(?:\s+(\d+)\D*)?$/);
  return { road: m[1], num: m[2] ? +m[2] : null };
};

/** Uses bus stops on the same street as landmarks when the map has no exact house. */
export function nearbyStop(street, city) {
  const c = db?.byCity.get(cityKey(city));
  const want = streetParts(street);
  if (!c || want.road.length < 2) return null;
  let best = null;
  for (const s of c.stops) {
    const p = streetParts(s.street);
    if (p.road !== want.road) continue;
    const gap = want.num != null && p.num != null ? Math.abs(p.num - want.num) : 999;
    if (!best || gap < best.gap) best = { lat: s.lat, lng: s.lng, gap };
  }
  return best;
}

function cityBox(city) {
  const c = db?.byCity.get(cityKey(city));
  if (!c) return null;
  const mid = a => { a.sort((x, y) => x - y); return [a[Math.floor(a.length * .03)], a[Math.ceil(a.length * .97) - 1]]; };
  const [s, n] = mid(c.stops.map(x => x.lat)), [w, e] = mid(c.stops.map(x => x.lng));
  return { w: w - .015, e: e + .015, s: s - .012, n: n + .012 };
}

const CACHE = 'zariz_geo_v1';
const cache = () => { try { return JSON.parse(localStorage.getItem(CACHE)) || {}; } catch { return {}; } };
let lastCall = 0, queue = Promise.resolve();
// The free address service allows one request per second
const polite = fn => queue = queue.catch(() => {}).then(async () => {
  await new Promise(r => setTimeout(r, Math.max(0, lastCall + 1100 - Date.now())));
  lastCall = Date.now();
  return fn();
});

async function nominatim(params) {
  const q = new URLSearchParams({ format: 'jsonv2', addressdetails: 1, limit: 5, countrycodes: 'il', 'accept-language': 'he', ...params });
  return polite(async () => {
    const r = await fetch('https://nominatim.openstreetmap.org/search?' + q, { signal: AbortSignal.timeout(9000) });
    if (!r.ok) throw new Error('address search ' + r.status);
    return r.json();
  });
}

/** The street next to a point, with its map details and shape. */
export const reverseStreet = p => polite(async () => {
  const q = new URLSearchParams({ format: 'jsonv2', lat: p.lat, lon: p.lng, zoom: 17, layer: 'address', extratags: 1, polygon_geojson: 1, 'accept-language': 'he' });
  const r = await fetch('https://nominatim.openstreetmap.org/reverse?' + q, { signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw new Error('street check ' + r.status);
  return r.json();
});

/** Returns {lat,lng,approx,city} or null. Throws only when the service could not be reached. */
export async function geocode(text, fallbackCity) {
  const { street, city } = splitAddress(text, fallbackCity);
  const key = norm(street) + '|' + cityKey(city), saved = cache();
  if (saved[key]) return saved[key];
  const near = nearbyStop(street, city), box = cityBox(city), num = streetParts(street).num;
  let hit = null, failed = null;
  try {
    const list = await nominatim({ q: city ? `${street}, ${city}` : street, ...(box && { viewbox: [box.w, box.n, box.e, box.s].join(','), bounded: 1 }) });
    const exact = num != null && list.find(x => parseInt(x.address?.house_number) === num);
    const x = exact || list[0];
    if (x) hit = { lat: +x.lat, lng: +x.lon, approx: !exact && num != null, city: city || x.address?.city || x.address?.town || x.address?.village || '' };
  } catch (e) { failed = e; }
  // A stop on the same street with a close house number beats "somewhere on this street"
  if (near && (!hit || (hit.approx && near.gap <= 20))) hit = { lat: near.lat, lng: near.lng, approx: true, city };
  if (!hit && failed) throw failed;
  if (hit && !failed) { saved[key] = hit; try { localStorage.setItem(CACHE, JSON.stringify(saved)); } catch {} }
  return hit;
}

export function airKm(a, b) {
  const r = x => x * Math.PI / 180, h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
// Rough guess when road data is unavailable: roads are ~1.4x longer than a straight line, 40 km/h without traffic
const guess = (a, b) => { const km = airKm(a, b) * 1.4; return { km, sec: km / 40 * 3600 }; };
const coords = pts => pts.map(p => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join(';');

// `side` marks a point that must be reached on its own side of the road, as a bus or van would.
const sides = pts => pts.some(p => p.side) ? '&approaches=' + pts.map(p => p.side ? 'curb' : 'unrestricted').join(';') : '';
const COMPASS = ['צפון', 'צפון־מזרח', 'מזרח', 'דרום־מזרח', 'דרום', 'דרום־מערב', 'מערב', 'צפון־מערב'];
/** How the road reaches a stop: {side:'right'|'left'|'', heading, street}. */
const arrival = leg => {
  const last = leg.steps?.[leg.steps.length - 1], m = last?.maneuver;
  return m ? { side: m.modifier === 'right' || m.modifier === 'left' ? m.modifier : '', heading: COMPASS[Math.round((m.bearing_before || 0) / 45) % 8], street: last.name || '' } : null;
};

/** Driving-time matrix in seconds. real=false means straight-line estimates. */
export async function timeMatrix(pts) {
  // If a stop cannot be reached on its own side, ask again without that rule
  for (const rule of pts.length <= 100 ? new Set([sides(pts), '']) : []) try {
    const r = await fetch(`https://router.project-osrm.org/table/v1/driving/${coords(pts)}?annotations=duration${rule}`, { signal: AbortSignal.timeout(15000) });
    const d = await r.json();
    if (d.code === 'Ok') return { real: true, cost: d.durations.map((row, i) => row.map((v, j) => v ?? guess(pts[i], pts[j]).sec)) };
  } catch {}
  return { real: false, cost: pts.map(a => pts.map(b => guess(a, b).sec)) };
}

/** Road line and per-leg time/distance for points already in order. */
export async function roadRoute(pts) {
  if (pts.length < 2) return { real: true, legs: [], line: pts.map(p => [p.lat, p.lng]) };
  for (const rule of pts.length <= 100 ? new Set([sides(pts), '']) : []) try {
    const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${coords(pts)}?overview=full&geometries=geojson&steps=true${rule}`, { signal: AbortSignal.timeout(15000) });
    const d = await r.json();
    if (d.code === 'Ok') return { real: true, legs: d.routes[0].legs.map(l => ({ km: l.distance / 1000, sec: l.duration, arrive: arrival(l) })), line: d.routes[0].geometry.coordinates.map(([x, y]) => [+y.toFixed(5), +x.toFixed(5)]) };
  } catch {}
  return { real: false, legs: pts.slice(1).map((p, i) => guess(pts[i], p)), line: pts.map(p => [p.lat, p.lng]) };
}

/**
 * How much longer a drive usually takes than on an empty road, by weekday and hour.
 * Set by comparing routes in six cities with typical traffic data. Not live traffic.
 */
export function slowdown(date, crowded) {
  const h = date.getHours(), d = date.getDay(), rest = (d === 5 && h >= 15) || (d === 6 && h < 19);
  const base = h >= 22 || h < 6 ? 1.1 : rest || h >= 19 ? 1.15 : h < 7 ? 1.2 : h >= 10 && h < 13 ? 1.35 : 1.4;
  return base * (crowded ? 1.4 : 1);
}
/** The central metro area and Jerusalem, where city streets are about 1.4x slower than elsewhere. */
export const isCrowded = p => (p.lat > 31.9 && p.lat < 32.25 && p.lng > 34.7 && p.lng < 34.97) || (p.lat > 31.7 && p.lat < 31.87 && p.lng > 35.13 && p.lng < 35.27);
