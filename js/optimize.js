// Finds a fast visiting order. `cost[i][j]` is the driving time from i to j and does not
// have to equal cost[j][i] (one-way streets), so every candidate is measured in full.
export function pathCost(order, cost) {
  let t = 0;
  for (let i = 1; i < order.length; i++) t += cost[order[i - 1]][order[i]];
  return t;
}

/** start / end: index that must be first / last, or null when free. */
export function solve(cost, { start = null, end = null, budgetMs = 500, seed = 7 } = {}) {
  const n = cost.length;
  if (n <= 1) return [...Array(n).keys()];
  const free = [...Array(n).keys()].filter(i => i !== start && i !== end);
  const wrap = mid => [...(start != null ? [start] : []), ...mid, ...(end != null ? [end] : [])];
  const score = mid => pathCost(wrap(mid), cost);
  let rnd = seed;
  const rand = k => { rnd = (rnd * 1103515245 + 12345) & 0x7fffffff; return Math.floor((rnd / 0x7fffffff) * k) % k; };

  const nearest = first => {
    const left = new Set(free), out = [];
    let at = start;
    if (first != null) { out.push(first); left.delete(first); at = first; }
    while (left.size) {
      let best = null;
      for (const j of left) if (best == null || cost[at][j] < cost[at][best]) best = j;
      out.push(best); left.delete(best); at = best;
    }
    return out;
  };

  const improve = mid => {
    let best = score(mid), again = true;
    while (again) {
      again = false;
      // Move a run of 1-3 stops elsewhere, in either direction
      for (let len = 1; len <= 3 && !again; len++)
        for (let i = 0; i + len <= mid.length && !again; i++) {
          const run = mid.slice(i, i + len), rest = [...mid.slice(0, i), ...mid.slice(i + len)];
          for (let j = 0; j <= rest.length && !again; j++)
            for (const r of len > 1 ? [run, [...run].reverse()] : [run]) {
              const cand = [...rest.slice(0, j), ...r, ...rest.slice(j)], s = score(cand);
              if (s < best - 1e-6) { mid = cand; best = s; again = true; break; }
            }
        }
      // Reverse a section
      for (let i = 0; i < mid.length - 1 && !again; i++)
        for (let j = i + 1; j < mid.length && !again; j++) {
          const cand = [...mid.slice(0, i), ...mid.slice(i, j + 1).reverse(), ...mid.slice(j + 1)], s = score(cand);
          if (s < best - 1e-6) { mid = cand; best = s; again = true; }
        }
      if (Date.now() > deadline) break;
    }
    return [mid, best];
  };

  const deadline = Date.now() + budgetMs;
  let best = null, bestScore = Infinity;
  const consider = mid => { const [m, s] = improve(mid); if (s < bestScore) { best = m; bestScore = s; } };
  if (start != null) consider(nearest(null));
  else for (const f of free) { consider(nearest(f)); if (Date.now() > deadline) break; }

  // Shake the best answer and re-improve until time runs out
  for (let k = 0; best.length > 3 && k < 400 && Date.now() < deadline; k++) {
    const cuts = [rand(best.length + 1), rand(best.length + 1), rand(best.length + 1)].sort((a, b) => a - b);
    const [a, b, c] = cuts;
    consider([...best.slice(0, a), ...best.slice(b, c), ...best.slice(a, b), ...best.slice(c)]);
  }
  return wrap(best);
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
