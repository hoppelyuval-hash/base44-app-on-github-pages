// Finds a fast visiting order. `cost[i][j]` is the driving time from i to j and does not
// have to equal cost[j][i] (one-way streets), so every candidate is measured in full.
export function pathCost(order, cost) {
  let t = 0;
  for (let i = 1; i < order.length; i++) t += cost[order[i - 1]][order[i]];
  return t;
}

const NONE = -1; // stands for "no fixed first / last point"

/** Improves an order in place. The first and last items stay put; NONE there means a free end. */
function improve(p, cost, deadline) {
  const m = p.length, C = (a, b) => a < 0 || b < 0 ? 0 : cost[a][b], F = new Float64Array(m), B = new Float64Array(m);
  // Running totals forwards and backwards, so each change is priced without re-adding the whole route
  const sums = () => { for (let k = 1; k < m; k++) { F[k] = F[k - 1] + C(p[k - 1], p[k]); B[k] = B[k - 1] + C(p[k], p[k - 1]); } };
  sums();
  for (let again = true; again && Date.now() < deadline;) {
    again = false;
    // Reverse a section
    for (let i = 1; i < m - 2; i++) for (let j = i + 1; j < m - 1; j++) {
      const d = C(p[i - 1], p[j]) + C(p[i], p[j + 1]) + B[j] - B[i] - C(p[i - 1], p[i]) - C(p[j], p[j + 1]) - F[j] + F[i];
      if (d < -1e-6) { for (let a = i, b = j; a < b; a++, b--) [p[a], p[b]] = [p[b], p[a]]; sums(); again = true; }
    }
    // Move a run of stops elsewhere, in either direction
    for (let len = 1; len <= 8; len++) for (let i = 1; i + len < m; i++) {
      const e = i + len - 1, gain = C(p[i - 1], p[i]) + C(p[e], p[e + 1]) - C(p[i - 1], p[e + 1]), turn = B[e] - B[i] - F[e] + F[i];
      let best = -1e-6, at = -1, flip = false;
      for (let q = 0; q < m - 1; q++) {
        if (q >= i - 1 && q <= e) continue;
        const base = -C(p[q], p[q + 1]) - gain, d = base + C(p[q], p[i]) + C(p[e], p[q + 1]), r = base + turn + C(p[q], p[e]) + C(p[i], p[q + 1]);
        if (d < best) { best = d; at = q; flip = false; }
        if (r < best) { best = r; at = q; flip = true; }
      }
      if (at < 0) continue;
      const run = p.splice(i, len); if (flip) run.reverse();
      p.splice(at < i ? at + 1 : at + 1 - len, 0, ...run); sums(); again = true;
    }
  }
  return F[m - 1];
}

/** Serves a stop the first time the route drives past it, when that costs no real extra driving. */
export function serveOnTheWay(order, cost, { start = null, end = null, slack = 5 } = {}) {
  const p = [start ?? NONE, ...order.filter(i => i !== start && i !== end), end ?? NONE], C = (a, b) => a < 0 || b < 0 ? 0 : cost[a][b];
  let spare = Math.max(slack, pathCost(order, cost) * .01); // small extras must not add up
  for (let k = 2; k < p.length - 1; k++) {
    const x = p[k], gain = C(p[k - 1], x) + C(x, p[k + 1]) - C(p[k - 1], p[k + 1]);
    for (let q = start == null ? 1 : 0; q < k - 1; q++) {
      const d = C(p[q], x) + C(x, p[q + 1]) - C(p[q], p[q + 1]);
      // It must be on the way there too, not only cheap overall
      if (d > slack || d - gain > Math.min(slack, spare)) continue;
      p.splice(k, 1); p.splice(q + 1, 0, x); spare -= Math.max(0, d - gain);
      break;
    }
  }
  return p.filter(i => i !== NONE);
}

/** start / end: index that must be first / last, or null when free. */
export function solve(cost, { start = null, end = null, budgetMs = cost.length > 25 ? 1500 : 400, seed = 7 } = {}) {
  const n = cost.length;
  if (n <= 1) return [...Array(n).keys()];
  const free = [...Array(n).keys()].filter(i => i !== start && i !== end), began = Date.now(), deadline = began + budgetMs;
  if (!free.length) return [start, end].filter(i => i != null);
  let rnd = seed;
  const rand = k => { rnd = (rnd * 1103515245 + 12345) & 0x7fffffff; return Math.floor((rnd / 0x7fffffff) * k) % k; };
  const nearest = first => {
    const left = new Set(free), out = [start ?? NONE];
    let at = first ?? start;
    if (first != null) { out.push(first); left.delete(first); }
    while (left.size) {
      let best = null;
      for (const j of left) if (best == null || cost[at][j] < cost[at][best]) best = j;
      out.push(best); left.delete(best); at = best;
    }
    return [...out, end ?? NONE];
  };
  let best = null, bestScore = Infinity;
  const consider = p => { const s = improve(p, cost, deadline); if (s < bestScore - 1e-6) { best = p; bestScore = s; } };
  if (start != null) consider(nearest(null));
  else for (const f of free) { consider(nearest(f)); if (Date.now() > began + budgetMs / 3) break; }

  // Shake a part of the best answer and re-improve until time runs out
  for (let k = 0; free.length > 3 && k < 300 * free.length && Date.now() < deadline; k++) {
    const span = Math.min(free.length, 30), from = 1 + rand(free.length - span + 1);
    const [a, b, c] = [rand(span + 1), rand(span + 1), rand(span + 1)].sort((x, y) => x - y).map(x => x + from);
    if (a === b || b === c) continue;
    consider([...best.slice(0, a), ...best.slice(b, c), ...best.slice(a, b), ...best.slice(c)]);
  }
  return best.filter(i => i !== NONE);
}

/** Orders only the given points; returns their original numbers. */
export function solveSome(idx, cost, { start = null, end = null, ...rest } = {}, how = solve) {
  const at = i => i == null ? null : idx.indexOf(i);
  return how(idx.map(a => idx.map(b => cost[a][b])), { start: at(start), end: at(end), ...rest }).map(i => idx[i]);
}

/**
 * Finds stops worth reaching on foot from a parked car. `pairs` holds {park, foot, sec}, `value(sec)` turns
 * empty-road seconds into expected ones, and `allowed(pair)` is asked only about pairs that save enough.
 * Returns the chosen pairs and the order of the stops that are still driven to.
 */
export async function planWalks(order, cost, { start = null, end = null, pairs, allowed, value = s => s, least = 60 }) {
  const tidy = o => {
    const p = [start ?? NONE, ...o.filter(i => i !== start && i !== end), end ?? NONE];
    improve(p, cost, Date.now() + 150);
    const r = p.filter(i => i !== NONE); return pathCost(r, cost) < pathCost(o, cost) ? r : o;
  };
  const chosen = [], busy = new Set();
  let now = tidy(order), open = pairs.slice();
  while (open.length) {
    let best = null;
    for (const p of open) {
      const o = tidy(now.filter(i => i !== p.foot)), gain = value(pathCost(now, cost) - pathCost(o, cost)) - p.sec;
      if (gain >= least && (!best || gain > best.gain)) best = { p, o, gain };
    }
    if (!best) break;
    const { park, foot } = best.p, same = p => (p.park === park && p.foot === foot) || (p.park === foot && p.foot === park);
    if (await allowed(best.p)) { chosen.push(best.p); busy.add(park).add(foot); now = best.o; open = open.filter(p => !busy.has(p.park) && !busy.has(p.foot)); }
    else open = open.filter(p => !same(p));
  }
  if (!chosen.length) return { chosen, order };
  const full = solveSome(now, cost, { start, end });
  if (pathCost(full, cost) < pathCost(now, cost) - 1e-6) now = full;
  // A walk must still be worth it in the final order
  for (const p of [...chosen]) {
    let back = null;
    for (let k = start == null ? 0 : 1; k <= now.length - (end == null ? 0 : 1); k++) { const o = [...now.slice(0, k), p.foot, ...now.slice(k)]; if (!back || pathCost(o, cost) < pathCost(back, cost)) back = o; }
    back = tidy(back);
    if (value(pathCost(back, cost) - pathCost(now, cost)) - p.sec < least) { now = back; chosen.splice(chosen.indexOf(p), 1); }
  }
  return { chosen, order: chosen.length ? now : order };
}

/**
 * Picks as many stops as possible that still satisfy `fits(order)`, and orders them.
 * `must` holds stops that are always included. Returns {order, left}.
 */
export function solveWithin(cost, fits, { start = null, end = null, must = [], budgetMs = 700 } = {}) {
  const all = [...Array(cost.length).keys()], stops = all.filter(i => i !== start && i !== end), until = Date.now() + budgetMs;
  const plan = (chosen, ms) => {
    const idx = [...(start != null ? [start] : []), ...chosen, ...(end != null ? [end] : [])];
    const sub = idx.map(a => idx.map(b => cost[a][b]));
    return solve(sub, { start: start != null ? 0 : null, end: end != null ? idx.length - 1 : null, budgetMs: ms }).map(i => idx[i]);
  };
  const full = plan(stops, 400);
  if (fits(full)) return { order: full, left: [] };

  // Add the stop that lengthens the route least, for as long as the result still fits
  const grow = order => {
    let rest = stops.filter(i => !order.includes(i));
    while (rest.length) {
      const options = [];
      for (const s of rest) for (let p = start != null ? 1 : 0; p <= order.length - (end != null ? 1 : 0); p++) {
        const a = order[p - 1], b = order[p];
        options.push([(a != null ? cost[a][s] : 0) + (b != null ? cost[s][b] : 0) - (a != null && b != null ? cost[a][b] : 0), s, p]);
      }
      options.sort((x, y) => x[0] - y[0]);
      let next = null;
      for (const [, s, p] of options.slice(0, 12)) { const c = [...order.slice(0, p), s, ...order.slice(p)]; if (fits(c)) { next = c; break; } }
      if (!next) return order;
      order = next; rest = rest.filter(i => order.includes(i) === false);
    }
    return order;
  };
  const size = o => pathCost(o, cost), inner = o => o.filter(i => i !== start && i !== end);
  const better = (a, b) => !b || a.length > b.length || (a.length === b.length && size(a) < size(b) - 1e-6);
  let best = null;
  // Different first choices lead to different neighbourhoods, so try each
  for (const seed of [null, ...stops.filter(i => !must.includes(i))]) {
    const first = plan([...must, ...(seed != null ? [seed] : [])], 15);
    if (seed != null && !fits(first)) continue;
    let o = grow(first);
    const tidy = plan(inner(o), 25);
    if (fits(tidy) || !fits(o)) o = grow(tidy);
    if (better(o, best)) best = o;
    if (Date.now() > until) break;
  }
  return { order: best, left: stops.filter(i => !best.includes(i)) };
}
