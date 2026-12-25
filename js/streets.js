// Decides where the driver can leave the car and cross the street on foot to the next stop.
// Anything the map does not say clearly counts as "no", so the car then goes to the right side.
import { airKm, reverseStreet } from './geo.js';

const SMALL = ['residential', 'living_street', 'unclassified', 'tertiary'];
export const NEAR = 70; // metres between two stops, in a straight line

/** Seconds on foot there and back, including waiting to cross both times. */
export const walkSec = m => Math.round(2 * (m * 1.2 / 1.25 + 15));
// Crossing also saves parking the car a second time, about 45 seconds. 'save' asks for half a minute of
// profit after that; 'always' crosses wherever the street allows it unless it costs over a minute.
export const LEAST = { save: 30 - 45, always: -60 - 45 };
export const metres = (a, b) => airKm(a, b) * 1000;

/** What the map says about the street next to a stop, from an address-service answer. */
export function readStreet(p, j) {
  const t = j?.extratags || {}, line = j?.geojson?.type === 'LineString' ? j.geojson.coordinates : null;
  if (j?.category !== 'highway' || j.osm_type !== 'way' || !line) return { ok: false };
  // The nearest point of the street shows on which side of it the stop stands
  const kx = 111320 * Math.cos(p.lat * Math.PI / 180), ky = 110540;
  let best = null;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay, bx, by] = [(line[i - 1][0] - p.lng) * kx, (line[i - 1][1] - p.lat) * ky, (line[i][0] - p.lng) * kx, (line[i][1] - p.lat) * ky];
    const dx = bx - ax, dy = by - ay, f = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1))), x = ax + f * dx, y = ay + f * dy, d = Math.hypot(x, y);
    if (!best || d < best.d) best = { d, x: d ? x / d : 0, y: d ? y / d : 0 };
  }
  // Each side of a road with a divider is mapped as its own one-way line
  const divided = !!t.oneway && t.oneway !== 'no' || t.dual_carriageway === 'yes', lanes = parseInt(t.lanes), max = parseInt(t.maxspeed);
  return { ok: SMALL.includes(j.type) && !divided && !(lanes > 2) && !(max > 50) && !!j.name && best.d > 1 && best.d < 25, name: j.name || '', x: +best.x.toFixed(2), y: +best.y.toFixed(2) };
}

/** Same small two-way street, with the stops on opposite sides of it. */
export const facing = (a, b) => a.ok && b.ok && a.name === b.name && a.x * b.x + a.y * b.y < -.5;

const KEY = 'zariz_streets_v1';
/** Returns a checker for one ordering run. It asks the map about a limited number of stops and remembers the answers. */
export function crossingCheck(limit = 20, ask = reverseStreet) {
  let saved = {}, left = limit;
  try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}
  const street = async p => {
    const k = `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
    if (!saved[k]) {
      if (left-- <= 0) return { ok: false };
      try { saved[k] = readStreet(p, await ask(p)); } catch { left = 0; return { ok: false }; }
      try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch {}
    }
    return saved[k];
  };
  return async (a, b) => { const s = await street(a); return s.ok && facing(s, await street(b)); };
}
