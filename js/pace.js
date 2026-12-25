// How long the stops really take, worked out from the times stops were ticked off.
// Entry: {at, status, drive (expected seconds on the road to it), plan (minutes allowed at the stop)}.
// Start: {at, sec (planned total)}. Times are in milliseconds.

const TOGETHER = 60; // ticks closer than this (seconds) were made in one go, so they share one time

/** Splits a day into stretches of work. Long unexplained waits count as breaks, not as slow work. */
export function measureDay(entries, starts) {
  const segs = [];
  let prev = null, cur = null;
  for (const e of [...entries].sort((a, b) => a.at - b.at)) {
    const start = starts.filter(s => s.at <= e.at && (!prev || s.at >= prev.at)).pop();
    const from = start?.at ?? prev?.at, gap = from == null ? null : (e.at - from) / 1000;
    const known = typeof e.drive === 'number', stop = e.status === 'done' ? 1 : 0, want = known ? e.drive + stop * e.plan * 60 : 0;
    if (prev && !start && gap < TOGETHER) { if (cur && known) { cur.gap += gap; cur.want += want; cur.drive += e.drive; cur.n += stop; cur.names.push(e.name); } }
    else if (gap == null || !known) cur = null;
    else segs.push(cur = { gap, want, drive: e.drive, n: stop, names: [e.name] });
    prev = e;
  }
  let real = 0, want = 0, breaks = 0, n = 0, atStops = 0, slowest = null;
  for (const s of segs) {
    const extra = s.gap - s.want;
    s.paused = extra > 900 + 180 * Math.max(0, s.n - 1);
    if (s.paused) breaks += extra;
    real += s.paused ? s.want : s.gap; want += s.want;
    // Ticked long before the drive could have ended: not a measurement
    s.odd = s.gap < s.drive / 2;
    if (s.paused || s.odd || !s.n) continue;
    n += s.n; atStops += s.gap - s.drive;
    if (s.names.length === 1 && (!slowest || s.gap - s.drive > slowest.sec)) slowest = { name: s.names[0], sec: s.gap - s.drive };
  }
  return { segs, real, want, breaks, n, perStop: n ? Math.max(0, atStops / n) : null, slowest, together: segs.some(s => s.names.length > 2) };
}

/** Average minutes at a stop over the latest stops, or null until there are enough of them. */
export function learnedMinutes(days, need = 5, recent = 60) {
  let n = 0, sec = 0;
  for (const s of days.flatMap(d => d.segs).reverse()) {
    if (s.paused || s.odd || !s.n || n >= recent) continue;
    n += s.n; sec += s.gap - s.drive;
  }
  return n < need ? null : Math.max(.5, Math.min(30, Math.round(sec / n / 30) / 2));
}

/** 'fast' | 'slow' | 'even' compared with the plan, or null when there is too little to judge. */
export function verdict(day) {
  if (!day || day.n < 3 || !day.want) return null;
  const diff = day.real - day.want, pct = Math.round(Math.abs(diff) / day.want * 100);
  return { kind: Math.abs(diff) < 180 || pct < 7 ? 'even' : diff < 0 ? 'fast' : 'slow', pct, min: Math.round(Math.abs(diff) / 60) };
}
