import { parseList, cleanLine } from './parse.js';
import { solve, solveWithin, serveOnTheWay } from './optimize.js';
import * as geo from './geo.js';
import { navLinks, googleParts } from './links.js';
import { measureDay, learnedMinutes, verdict } from './pace.js';

/* ---------- small helpers ---------- */
const $ = (s, el = document) => el.querySelector(s);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const isNum = v => typeof v === 'number' && isFinite(v);

/** Builds an element. Text is always inserted as text, never as HTML. */
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter(k => k != null && k !== false));
  return el;
}
const svg = (inner, attrs) => { const t = document.createElement('template'); t.innerHTML = `<svg ${attrs} aria-hidden="true">${inner}</svg>`; return t.content.firstChild; };
const ICONS = {
  gear: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2.2"/><circle cx="8" cy="17" r="2.2"/>',
  turn: '<path d="M7 21V11a4 4 0 0 1 4-4h8M15 3l4 4-4 4"/>', star: '<path d="M6 4h12v16l-6-4.5L6 20z"/>', plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
  paste: '<path d="M9 4h6v3H9zM9 5.5H6V20h12V5.5h-3M9 12h6M9 16h4"/>', grip: '<path d="M5 9h14M5 15h14"/>', check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  nav: '<path d="M20 4L4 11l7 2 2 7z"/>', me: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>', flag: '<path d="M6 21V4h12l-3 4 3 4H6"/>',
  back: '<path d="M9 5l7 7-7 7"/>', more: '<path d="M15 5l-7 7 7 7"/>', big: '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>', phone: '<path d="M6 3h3l2 5-2.5 1.5a12 12 0 0 0 6 6L16 13l5 2v3a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3z"/>',
  trash: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>', loop: '<path d="M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5"/>', clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
};
const icon = n => svg(ICONS[n], 'class="i" viewBox="0 0 24 24"');
// The car faces left, the direction of travel in Hebrew
const CAR = '<path d="M3 17v-5l7-2 6-6h16l7 6 2 3v4z" fill="#fff" stroke="#101b4a" stroke-width="2" stroke-linejoin="round"/><path d="M13 10l4-4h6v4zM26 6h5l5 4H26z" fill="#101b4a"/><circle cx="12" cy="17" r="4" fill="#101b4a" stroke="#fff" stroke-width="1.5"/><circle cx="33" cy="17" r="4" fill="#101b4a" stroke="#fff" stroke-width="1.5"/>';
const car = () => svg(CAR, 'class="car" viewBox="0 0 44 22"');

function toast(msg, action, fn) {
  const t = h('div', { class: 'toast' }, msg, action && h('button', { onclick: () => { t.remove(); fn(); } }, action));
  $('#toasts').replaceChildren(t);
  // Toasts must sit above an open sheet
  const top = [...document.querySelectorAll('dialog[open]')].pop();
  (top || document.body).append($('#toasts'));
  setTimeout(() => t.remove(), action ? 6000 : 3200);
}

/* ---------- saved data ---------- */
const KEY = 'zariz_v1';
const fresh = () => ({
  stops: [], ordered: false, route: null, driving: false,
  start: { mode: 'gps' }, end: { mode: 'any' }, saved: [], log: [], starts: [],
  settings: { city: '', nav: 'waze', service: 2, theme: 'auto', depart: '', until: '', side: true, mode: 'full', auto: true },
});
let S = (() => {
  try { const d = JSON.parse(localStorage.getItem(KEY)), f = fresh(); return d ? { ...f, ...d, settings: { ...f.settings, ...d.settings } } : f; }
  catch { return fresh(); }
})();
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { toast('אין מספיק מקום לשמירה בטלפון'); }
}
let work = null; // {label, pct} while ordering the route

const newStop = p => ({ id: uid(), name: '', addr: '', city: '', code: '', phone: '', note: '', lat: null, lng: null, approx: false, status: 'todo', leg: null, pin: false, ...p });
function fromStop(s, extra) { return newStop({ name: s.name, addr: s.street, city: s.city, code: s.code, lat: s.lat, lng: s.lng, ...extra }); }
const located = s => s.lat != null;
const todo = () => S.stops.filter(s => s.status === 'todo');
// 'later' stops did not fit before today's finish time. They always sit at the end of the list.
const later = () => S.stops.filter(s => s.status === 'later');
const today = () => S.stops.filter(s => s.status !== 'later');
/** Drops the current order, so every open stop is considered again. */
function unorder() { S.ordered = false; S.route = null; later().forEach(s => { s.status = 'todo'; }); }
const count = (n, one, many) => n === 1 ? one : `${n} ${many}`;
const mainCity = () => {
  const n = {}; for (const s of S.stops) if (s.city) n[s.city] = (n[s.city] || 0) + 1;
  return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || S.settings.city;
};

function applyTheme() {
  const dark = S.settings.theme === 'dark' || (S.settings.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('meta[name=theme-color]').content = dark ? '#0b1024' : '#f5f7ff';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

/* ---------- times ---------- */
const clock = ms => new Date(ms).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
const duration = sec => { const m = Math.max(1, Math.round(sec / 60)); return m < 60 ? `${m} דק׳` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} שע׳`; };
function departMs() {
  const m = /^(\d\d):(\d\d)$/.exec(S.settings.depart);
  if (!m || S.driving) return Date.now();
  const d = new Date(); d.setHours(+m[1], +m[2], 0, 0);
  return d < Date.now() - 6e5 ? d.getTime() + 864e5 : d.getTime();
}
/** The finish time asked for, or null when there is none or it has already passed. */
function deadlineMs() {
  const m = /^(\d\d):(\d\d)$/.exec(S.settings.until);
  if (!m) return null;
  const d = new Date(departMs()); d.setHours(+m[1], +m[2], 0, 0);
  return d > departMs() ? d.getTime() : null;
}
let crowded = false;
const checkCrowded = () => { const p = S.stops.filter(located); crowded = p.filter(geo.isCrowded).length * 2 > p.length; };
const driveMs = (sec, at) => sec * geo.slowdown(new Date(at), crowded) * 1000;
/** Minutes to allow at each stop: the average of earlier days, or the number from the settings until there is one. Today is left out so the plan stays the same all day. */
const measured = () => learnedMinutes([...new Set(S.log.map(e => dayKey(e.at)))].filter(k => k < dayKey()).sort().map(dayPace));
const stopMin = () => (S.settings.auto && measured()) || S.settings.service;
/** Arrival times for the stops still ahead, plus totals. */
function schedule() {
  checkCrowded();
  const begin = departMs(), eta = {}, mins = stopMin(), start = S.starts[S.starts.length - 1];
  let t = begin, km = 0, road = 0, n = 0, wait = false;
  // On the way, time already spent since the last tick belongs to the next stop. If nothing was
  // ticked yet on a whole-route drive, the plan is assumed to be on track until it runs over.
  if (S.driving && start && dayKey(start.at) === dayKey()) {
    const ticks = S.log.filter(e => e.at >= start.at), last = ticks.length ? Math.max(...ticks.map(e => e.at)) : start.at;
    t = last; wait = !ticks.length && S.settings.mode === 'full' ? 'all' : 'first';
  }
  const drive = leg => { const ms = driveMs(leg.sec, t); t += ms; road += ms; km += leg.km; };
  for (const s of todo()) {
    if (!located(s)) continue;
    if (s.leg) drive(s.leg);
    eta[s.id] = wait ? Math.max(t, Date.now()) : t;
    t += mins * 60000; n++;
    if (wait === 'first') { t = Math.max(t, Date.now()); wait = false; }
  }
  if (S.route?.endLeg) drive(S.route.endLeg);
  if (wait) t = Math.max(t, Date.now());
  return { eta, km, sec: (t - begin) / 1000, finish: t, road: road / 1000, n, mins };
}

/* ---------- ordering ---------- */
const position = () => new Promise((ok, no) => navigator.geolocation
  ? navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lng: p.coords.longitude }), no, { enableHighAccuracy: true, timeout: 9000, maximumAge: 30000 })
  : no(new Error('no gps')));

const step = (label, pct) => { work = { label, pct }; const w = $('.working'); if (!w) return render(); $('b', w).textContent = label; $('.car', w).style.transform = `translateX(${-pct / 100 * (w.clientWidth - 44)}px)`; };

const spot = s => ({ lat: s.lat, lng: s.lng, side: S.settings.side && !s.approx });

async function placePoint(p) {
  if (p.mode !== 'address' || !p.text) return null;
  if (isNum(p.lat)) return { lat: p.lat, lng: p.lng };
  const hit = await geo.geocode(p.text, mainCity());
  if (hit) Object.assign(p, { lat: hit.lat, lng: hit.lng });
  return hit;
}

async function order() {
  if (work) return;
  later().forEach(s => { s.status = 'todo'; });
  step('בודק את התחנות', 4);
  try {
    await geo.loadStops().catch(() => {});
    const missing = todo().filter(s => !located(s));
    let offline = false;
    for (const [i, s] of missing.entries()) {
      step(`מאתר כתובת ${i + 1} מתוך ${missing.length}`, 6 + 54 * i / missing.length);
      await locate(s).catch(() => { offline = true; });
    }
    step('בודק מאיפה יוצאים', 62);
    let start = null, end = null;
    if (S.start.mode === 'gps' || S.driving) start = await position().catch(() => { toast('אין גישה למיקום, אז המסלול מתחיל בתחנה הראשונה'); return null; });
    else {
      start = await placePoint(S.start).catch(() => null);
      if (!start) toast('כתובת היציאה לא נמצאה');
    }
    if (S.end.mode === 'return') end = S.driving ? S.route?.start || start : start;
    else if (S.end.mode === 'address') { end = await placePoint(S.end).catch(() => null); if (!end) toast('כתובת הסיום לא נמצאה'); }

    const ok = todo().filter(located), lost = todo().filter(s => !located(s)), past = S.stops.filter(s => s.status !== 'todo');
    if (!ok.length) { toast(offline ? 'אין חיבור לאינטרנט. נסה שוב כשיש קליטה' : 'לא נמצאו כתובות. לחץ על תחנה כדי לתקן'); return; }
    step('בודק זמני נסיעה', 72);
    const pts = [...(start ? [start] : []), ...ok.map(spot), ...(end ? [end] : [])], off = start ? 1 : 0;
    checkCrowded();
    const { cost } = await geo.timeMatrix(pts);
    step('מחפש את הסדר המהיר', 88);
    await new Promise(r => setTimeout(r, 60));
    const ends = { start: start ? 0 : null, end: end ? pts.length - 1 : null }, limit = deadlineMs(), mins = stopMin(), stopAt = i => ok[i - off];
    let seq, left = [], fitsAll = () => true;
    if (limit) {
      const fits = fitsAll = o => { // a minute is kept spare for rounding
        let t = departMs() + 60000;
        o.forEach((i, k) => { if (k) t += driveMs(cost[o[k - 1]][i], t); if (stopAt(i)) t += mins * 60000; });
        return t <= limit;
      };
      const best = solveWithin(cost, fits, { ...ends, must: ok.flatMap((s, i) => s.pin ? [i + off] : []) });
      seq = best.order; left = best.left.map(stopAt);
    } else seq = solve(cost, ends);
    const onWay = serveOnTheWay(seq, cost, ends);
    if (fitsAll(onWay)) seq = onWay;
    if (limit && left.length === ok.length) { toast(`אי אפשר להספיק אף תחנה עד ${S.settings.until}`); return; }
    left.forEach(s => { s.status = 'later'; s.leg = null; });
    const sorted = seq.map(stopAt).filter(Boolean);
    S.stops = [...past, ...sorted, ...lost, ...left];
    const origin = S.driving ? S.route?.start || start : start;
    await measure(start, end, origin);
    S.ordered = true;
    if (S.settings.until && !limit) toast(`השעה ${S.settings.until} כבר עברה, לכן סודרו כל התחנות`);
    else if (left.length) toast(`${count(left.length, 'תחנה אחת נשארה', 'תחנות נשארו')} ליום אחר`);
    else if (lost.length) toast(offline ? 'חלק מהכתובות לא נבדקו כי אין חיבור' : lost.length === 1 ? 'תחנה אחת לא נמצאה והועברה לסוף' : `${lost.length} תחנות לא נמצאו והועברו לסוף`);
  } catch (e) {
    console.error(e);
    toast('משהו השתבש. נסה שוב');
  } finally {
    work = null; save(); flip(render);
  }
}

async function locate(s) {
  const known = s.code && geo.findByCode(s.code);
  if (known) return Object.assign(s, { lat: known.lat, lng: known.lng, approx: false, city: known.city, addr: s.addr || known.street, name: s.name || known.name });
  const text = s.addr || s.name;
  if (!text) return s;
  const hit = await geo.geocode(text, s.city || mainCity());
  if (hit) Object.assign(s, { lat: hit.lat, lng: hit.lng, approx: hit.approx, city: s.city || hit.city });
  return s;
}

let measuring = 0;
async function measure(start = S.route?.from, end = S.route?.end, origin = S.route?.start) {
  const run = ++measuring, stops = todo().filter(located);
  const pts = [...(start ? [start] : []), ...stops.map(spot), ...(end ? [end] : [])];
  const r = await geo.roadRoute(pts);
  if (run !== measuring) return;
  const off = start ? 0 : -1;
  stops.forEach((s, i) => { s.leg = r.legs[i + off] || null; });
  const pin = p => p ? { lat: p.lat, lng: p.lng } : null;
  S.route = { from: pin(start), start: pin(origin), end: pin(end), line: r.line, real: r.real, endLeg: end ? r.legs[r.legs.length - 1] : null };
}
/** After a manual change to an ordered route: keep the order, refresh times and the line. */
async function remeasure() {
  save(); render();
  if (!S.ordered) return;
  await measure(); save(); render();
}

/* ---------- screens ---------- */
let map = null, mapFull = false, drawn = '';
const mapWrap = h('div', { class: 'map-wrap' }, h('div', { class: 'map', dir: 'ltr' }), h('button', { class: 'icon-btn map-btn', 'aria-label': 'הגדלת המפה', onclick: () => { mapFull = !mapFull; mapWrap.classList.toggle('full', mapFull); $('button.map-btn', mapWrap).replaceChildren(icon(mapFull ? 'x' : 'big')); map?.invalidateSize(); fit(); } }, icon('big')));
let layer = null, bounds = null;
const fit = () => bounds && map.fitBounds(bounds, { padding: mapFull ? [50, 90] : [26, 26], maxZoom: 16, animate: false });

function drawMap() {
  if (!window.L || !mapWrap.isConnected) return;
  const L = window.L;
  if (!map) {
    map = L.map($('.map', mapWrap), { zoomControl: false }).setView([32, 35], 8);
    map.attributionControl.setPrefix(false);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
    layer = L.layerGroup().addTo(map);
  }
  map.invalidateSize();
  const sig = JSON.stringify([S.route, S.stops.map(s => [s.id, s.status, s.lat])]);
  if (sig === drawn) return;
  drawn = sig;
  layer.clearLayers();
  const line = S.route?.line || [], pins = [];
  if (line.length > 1) {
    L.polyline(line, { color: '#fff', weight: 9, opacity: .95 }).addTo(layer);
    const top = L.polyline(line, { color: '#2348ff', weight: 5, className: 'road-line' }).addTo(layer);
    top.getElement()?.setAttribute('pathLength', 1);
  }
  const pin = (p, text, cls = '') => { pins.push([p.lat, p.lng]); return L.marker([p.lat, p.lng], { icon: L.divIcon({ className: '', iconSize: [28, 28], html: h('div', { class: 'pin num ' + cls }, text) }) }).addTo(layer); };
  if (S.route?.start) pin(S.route.start, '●', 'edge');
  if (S.route?.end && S.end.mode === 'address') pin(S.route.end, '■', 'edge');
  S.stops.forEach((s, i) => located(s) && s.status !== 'later' && pin(s, i + 1, s.status === 'done' ? 'done' : '').on('click', () => stopSheet(s)));
  bounds = pins.length ? L.latLngBounds([...pins, ...line]) : null;
  fit();
}

// The home screen stays up until its list changes, so pasting or loading a route leaves it
let home = null;
const listSig = () => S.stops.map(s => s.id).join();

function render() {
  applyTheme();
  const app = $('#app'), y = scrollY, n = S.stops.length, plan = S.ordered && !work ? schedule() : null;
  const kids = [h('header', { class: 'top' },
    h('h1', { class: 'brand' }, h('button', { 'aria-label': 'זריז, מסך הבית', onclick: () => { if (work) return; home = listSig(); render(); scrollTo(0, 0); } }, h('img', { src: 'icons/icon-192.png', alt: '' }), 'זריז')),
    h('button', { class: 'icon-btn', 'aria-label': 'מסלולים שמורים', onclick: savedSheet }, icon('star')),
    h('button', { class: 'icon-btn', 'aria-label': 'הגדרות', onclick: settingsSheet }, icon('gear')))];
  if (!n || (home === listSig() && !work)) kids.push(empty());
  else {
    if (S.ordered && S.route) {
      kids.push(mapWrap);
      if (plan && todo().length) kids.push(h('div', { class: 'totals num' },
        h('div', {}, h('b', {}, duration(plan.sec)), h('span', {}, 'זמן בשטח')), h('div', {}, h('b', {}, plan.km.toFixed(1)), h('span', {}, 'ק״מ')), h('div', {}, h('b', {}, clock(plan.finish)), h('span', {}, 'סיום משוער')),
        h('button', { class: 'split', onclick: settingsSheet }, `${duration(plan.road)} נסיעה + ${count(plan.n, 'עצירה אחת', 'עצירות')} של ${plan.mins} דק׳`, S.settings.auto && measured() ? ' (הממוצע שלך)' : ''),
        deadlineMs() && plan.finish > deadlineMs() + 60000 && h('span', { class: 'note' }, `הסיום יוצא אחרי ${S.settings.until}`), !S.route.real && h('span', { class: 'note' }, 'אין כרגע נתוני כבישים, לכן הזמנים הם הערכה גסה')));
    }
    kids.push(tripCard(), listHead(), stopList(today(), plan));
    if (later().length) kids.push(h('h2', { class: 'later-head' }, `ליום אחר · ${count(later().length, 'תחנה אחת', 'תחנות')}`), stopList(later(), null));
    kids.push(dock());
  }
  app.replaceChildren(...kids);
  if (work) step(work.label, work.pct);
  const open = $('.drive'); open?.remove();
  if (S.driving && n) { const v = driveView(); if (!open) v.classList.add('enter'); document.body.append(v); }
  scrollTo(0, y);
  drawMap();
}

const SCENE = `<path d="M0 118h320" stroke="var(--night)" stroke-width="34"/><path class="lane" d="M320 118H0" stroke="var(--lane)" stroke-width="3"/>
<g fill="var(--fill)"><rect x="20" y="42" width="46" height="59" rx="4"/><rect x="72" y="62" width="34" height="39" rx="4"/><rect x="214" y="30" width="38" height="71" rx="4"/><rect x="258" y="56" width="48" height="45" rx="4"/></g>
<g><path d="M56 101V60" stroke="var(--soft)" stroke-width="4"/><rect x="40" y="34" width="32" height="32" rx="9" fill="var(--sign)"/><text x="56" y="56" text-anchor="middle" font-weight="700" font-size="17" fill="#fff">2</text></g>
<g><path d="M236 101V46" stroke="var(--soft)" stroke-width="4"/><rect x="220" y="20" width="32" height="32" rx="9" fill="var(--sign)"/><text x="236" y="42" text-anchor="middle" font-weight="700" font-size="17" fill="#fff">1</text></g>
<g class="bob"><g transform="translate(118 78) scale(1.8)">${CAR}</g></g>`;
const empty = () => h('section', { class: 'empty' }, svg(SCENE, 'class="scene" viewBox="0 0 320 140"'),
  h('h2', {}, 'לאן נוסעים היום?'), h('p', {}, 'מדביקים רשימת תחנות או כתובות, ומקבלים את סדר הנסיעה המהיר.'),
  S.stops.length > 0 && h('button', { class: 'btn main', onclick: () => { home = null; render(); } }, icon('nav'), `חזרה למסלול · ${count(S.stops.length, 'תחנה אחת', 'תחנות')}`),
  h('button', { class: S.stops.length ? 'btn' : 'btn main', onclick: () => pasteSheet() }, icon('paste'), S.stops.length ? 'הדבקת רשימה חדשה' : 'הדבקת רשימה'), h('button', { class: 'btn', onclick: () => addSheet() }, icon('plus'), 'הוספת תחנה אחת'),
  dayLog(dayKey()).length > 0 && h('button', { class: 'btn', onclick: summarySheet }, icon('check'), 'סיכום היום'),
  S.stops.length > 0 && h('button', { class: 'btn bad', onclick: resetSheet }, icon('loop'), 'איפוס המסלול'));

function tripCard() {
  const row = (ic, small, text, fn) => h('button', { onclick: fn }, icon(ic), h('span', {}, h('small', {}, small), h('b', {}, text)), icon('more'));
  return h('section', { class: 'trip' + (S.ordered ? ' slim' : '') },
    row(S.start.mode === 'gps' ? 'me' : 'nav', 'יציאה', S.start.mode === 'gps' ? 'המיקום שלי' : S.start.text, () => pointSheet('start')),
    row('flag', 'סיום', S.end.mode === 'any' ? 'הכי מהיר' : S.end.mode === 'return' ? 'חזרה לנקודת היציאה' : S.end.text, () => pointSheet('end')),
    row('clock', S.settings.until ? 'יציאה וסיום' : 'שעת יציאה', !S.settings.until ? S.settings.depart || 'עכשיו' : S.settings.depart ? `${S.settings.depart}–${S.settings.until}` : `עד ${S.settings.until}`, departSheet));
}

const listHead = () => h('div', { class: 'list-head' }, h('h2', {}, count(today().length, 'תחנה אחת', 'תחנות')),
  h('button', { class: 'text-btn', onclick: saveRoute }, 'שמירה'), S.ordered && h('button', { class: 'text-btn', onclick: shareSheet }, 'עוד'),
  h('button', { class: 'text-btn bad', onclick: () => { const old = S; S = { ...S, stops: [], ordered: false, route: null, driving: false }; save(); render(); toast('הרשימה נמחקה', 'ביטול', () => { S = { ...S, stops: old.stops, ordered: old.ordered, route: old.route }; save(); render(); }); } }, 'ניקוי'));

function stopList(stops, plan) {
  return h('ol', { class: 'stops' + (S.ordered && plan ? ' ordered' : '') }, stops.map((s, i) => {
    const lost = !located(s) && S.ordered, sub = lost ? 'לא נמצאה במפה, לחץ לתיקון' : [s.addr !== s.name && s.addr, s.city && !s.name.includes(s.city) && s.city, s.approx && 'מיקום משוער'].filter(Boolean).join(' · ') || (located(s) ? '' : 'המיקום ייבדק בסידור');
    return h('li', { class: `stop ${s.status} ${lost ? 'lost' : ''}`, 'data-id': s.id },
      h('button', { class: 'body', onclick: () => stopSheet(s) }, h('span', { class: 'badge num' }, s.status === 'done' ? icon('check') : lost ? '!' : s.status === 'later' ? icon('clock') : i + 1),
        h('span', { class: 'txt' }, h('b', {}, s.name || s.addr || s.code), sub && h('small', {}, sub)),
        plan?.eta[s.id] && h('span', { class: 'eta num' }, clock(plan.eta[s.id]))),
      s.status !== 'later' && stops.length > 1 && h('span', { class: 'grip', onpointerdown: e => drag(e, s) }, icon('grip')));
  }));
}

function dock() {
  if (work) return h('div', { class: 'dock' }, h('div', { class: 'working', role: 'status' }, h('b', {}, work.label), h('div', { class: 'road' }), car()));
  const left = todo().length;
  return h('div', { class: 'dock' }, h('button', { class: 'btn square', 'aria-label': 'הוספת תחנות', onclick: () => addSheet() }, icon('plus')),
    !left && later().length ? h('button', { class: 'btn main', onclick: nextDay }, icon('loop'), `המשך עם ${count(later().length, 'התחנה שנשארה', 'התחנות שנשארו')}`)
      : !left ? h('button', { class: 'btn main', onclick: () => { S.stops.forEach(s => s.status = 'todo'); unorder(); save(); render(); } }, icon('loop'), 'התחלה מחדש')
      : S.ordered ? h('button', { class: 'btn main', onclick: () => { setOut(); S.driving = true; save(); render(); } }, icon('nav'), today().length > left ? 'ממשיכים בדרך' : 'יוצאים לדרך')
        : h('button', { class: 'btn main', onclick: order }, icon('loop'), 'סידור המסלול'));
}

const nextDay = () => { S.stops = later(); S.driving = false; unorder(); save(); render(); scrollTo(0, 0); };

/** Runs a change and slides every stop from its old place to its new one. */
function flip(change) {
  const at = () => new Map([...document.querySelectorAll('.stop')].map(e => [e.dataset.id, e.getBoundingClientRect().top + scrollY]));
  const before = at(); change();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const base = $('.stops')?.getBoundingClientRect().top + scrollY || 0, firstBefore = Math.min(...before.values());
  document.querySelectorAll('.stop').forEach((e, i) => {
    const was = before.get(e.dataset.id); if (was == null) return;
    const dy = (was - firstBefore) - (e.getBoundingClientRect().top + scrollY - base);
    if (dy) e.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 650, delay: Math.min(i * 25, 300), easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards' });
  });
}

function drag(e, s) {
  e.preventDefault();
  const li = e.target.closest('.stop'), ol = li.parentElement, all = [...ol.children], from = all.indexOf(li);
  const size = li.offsetHeight, startY = e.clientY + scrollY;
  let to = from, y = e.clientY, on = true;
  li.classList.add('drag'); ol.classList.add('dragging');
  li.setPointerCapture(e.pointerId);
  const place = () => {
    const dy = y + scrollY - startY;
    li.style.transform = `translateY(${dy}px) scale(1.02)`;
    to = Math.max(0, Math.min(all.length - 1, from + Math.round(dy / size)));
    all.forEach((x, i) => { if (x !== li) x.style.transform = i > from && i <= to ? `translateY(${-size}px)` : i < from && i >= to ? `translateY(${size}px)` : ''; });
  };
  const loop = () => { if (!on) return; const d = y < 110 ? -8 : y > innerHeight - 150 ? 8 : 0; if (d) { scrollBy(0, d); place(); } requestAnimationFrame(loop); };
  const move = ev => { y = ev.clientY; place(); };
  const drop = ev => {
    on = false; li.removeEventListener('pointermove', move); li.removeEventListener('pointerup', drop); li.removeEventListener('pointercancel', drop);
    if (ev.type === 'pointercancel' || to === from) return render();
    S.stops.splice(to, 0, S.stops.splice(S.stops.indexOf(s), 1)[0]);
    remeasure();
  };
  li.addEventListener('pointermove', move); li.addEventListener('pointerup', drop); li.addEventListener('pointercancel', drop);
  requestAnimationFrame(loop);
}

/* ---------- driving ---------- */
/** Remembers when work on this route began. Until the first tick, a later tap on navigation moves it. */
function setOut() {
  if (today().some(s => s.status !== 'todo')) return;
  const last = S.starts[S.starts.length - 1];
  if (last && !S.log.some(e => e.at >= last.at)) S.starts.pop();
  S.starts = [...S.starts.filter(x => x.at > Date.now() - 30 * 864e5), { at: Date.now(), sec: 0 }];
  S.starts[S.starts.length - 1].sec = schedule().sec;
  save();
}
/** How far the day is from the plan made when setting out. */
function driftText(plan) {
  const start = S.starts[S.starts.length - 1];
  if (!start || dayKey(start.at) !== dayKey() || !S.log.some(e => e.at >= start.at)) return '';
  const min = Math.round((plan.finish - start.at - start.sec * 1000) / 60000);
  return Math.abs(min) < 5 ? 'לפי התכנון' : min > 0 ? `${min} דק׳ מאחורי התכנון` : `${-min} דק׳ לפני התכנון`;
}
/** Which way the road leads to the stop, so the driver knows they are on its side. */
function arriveText(s) {
  const a = !s.approx && s.leg?.arrive;
  if (!a) return '';
  return `מגיעים בנסיעה לכיוון ${a.heading}${a.street ? ` ב${/^(רחוב|שדרות|דרך|כביש)/.test(a.street) ? '' : 'רחוב '}${a.street}` : ''}${a.side ? `, והתחנה בצד ${a.side === 'right' ? 'ימין' : 'שמאל'}` : ''}`;
}
const APPS = { waze: 'Waze', google: 'Google Maps', apple: 'מפות Apple' };
function driveView() {
  const left = todo(), s = left[0], total = today().length, gone = total - left.length, plan = schedule(), pct = gone / total * 100;
  const leave = () => { S.driving = false; save(); render(); };
  const top = h('header', { class: 'top' }, h('button', { class: 'icon-btn', 'aria-label': 'חזרה לרשימה', onclick: leave }, icon('back')), h('b', { class: 'num', style: 'margin-inline-end:auto' }, s ? `${gone + 1} מתוך ${total}` : ''),
    left.length > 1 && h('button', { class: 'text-btn', onclick: async () => { toast('מסדר מחדש מהמיקום שלך'); await order(); } }, 'סידור מכאן'));
  const track = h('div', { class: 'track' }, h('i', { style: `width:${pct}%` }), (() => { const c = car(); c.style.right = `calc((100% - 44px) * ${pct / 100})`; return c; })());
  if (!s) {
    const done = S.stops.filter(x => x.status === 'done').length, skipped = total - done, rest = later().length;
    return h('main', { class: 'drive' }, h('div', { class: 'drive-in' }, top, h('div', { class: 'finish' }, h('div', { class: 'tick' }, icon('check')), h('h2', {}, 'סיימת!'),
      h('p', {}, done === 1 ? 'תחנה אחת בוצעה' : `${done} תחנות בוצעו`, skipped ? (skipped === 1 ? ', אחת דולגה' : `, ${skipped} דולגו`) : ''), rest > 0 && h('p', {}, `${count(rest, 'תחנה אחת נשארה', 'תחנות נשארו')} ליום אחר`), paceTitle(verdict(dayPace(dayKey()))) && h('p', { class: 'pace-line' }, paceTitle(verdict(dayPace(dayKey())))), h('button', { class: 'btn main', style: 'margin-bottom:10px', onclick: summarySheet }, 'סיכום יום'), skipped > 0 && h('button', { class: 'btn', style: 'margin-bottom:10px', onclick: () => { S.stops.forEach(x => { if (x.status === 'skipped') { x.status = 'todo'; unlog(x); } }); save(); render(); } }, 'חזרה לתחנות שדולגו'), h('button', { class: 'btn', onclick: leave }, 'חזרה לרשימה'))));
  }
  if (S.settings.mode === 'full') return fullView(top, track);
  const mark = status => {
    if (card.classList.contains('leave')) return;
    card.classList.add('leave');
    setTimeout(() => {
      s.status = status; logStop(s); save(); render();
      toast(status === 'done' ? 'סומן כבוצע' : 'התחנה דולגה', 'ביטול', () => { s.status = 'todo'; unlog(s); save(); render(); });
    }, 200);
  };
  const late = deadlineMs() ? plan.finish > deadlineMs() + 60000 : S.settings.until && left.length > 0;
  const links = navLinks(s), main = APPS[S.settings.nav] ? S.settings.nav : 'waze', out = { target: '_blank', rel: 'noopener' };
  const card = h('section', { class: 'now' }, h('div', { class: 'meta' }, h('span', { class: 'badge num', style: 'box-shadow:none' }, S.stops.indexOf(s) + 1), h('span', { class: 'num' }, s.code && `תחנה ${s.code}`)),
    h('h2', {}, s.name || s.addr), h('p', { class: 'addr' }, [s.addr !== s.name && s.addr, s.city].filter(Boolean).join(', ')), s.note && h('p', { class: 'memo' }, s.note),
    arriveText(s) && h('p', { class: 'arrive' }, icon('turn'), arriveText(s)),
    s.approx && h('p', { class: 'memo' }, 'המיקום משוער, לכן הניווט ייפתח לפי הכתובת'),
    h('a', { class: 'btn main', href: links[main], onclick: setOut, ...out }, icon('nav'), `ניווט ב-${APPS[main]}`.replace('ב-מפות', 'במפות')),
    h('div', { class: 'row' }, Object.keys(APPS).filter(k => k !== main).map(k => h('a', { class: 'btn', href: links[k], ...out }, APPS[k])), s.phone && h('a', { class: 'btn', href: 'tel:' + s.phone, 'aria-label': 'חיוג' }, icon('phone'))));
  return h('main', { class: 'drive' }, h('div', { class: 'drive-in' }, top, track, card,
    h('div', { class: 'row act' }, h('button', { class: 'btn go', onclick: () => mark('done') }, icon('check'), 'בוצע'), h('button', { class: 'btn', onclick: () => mark('skipped') }, 'דילוג')),
    h('section', { class: 'after' }, h('h3', { class: 'num' }, left.length > 1 ? ['בהמשך', `סיום משוער ${clock(plan.finish)}`, driftText(plan)].filter(Boolean).join(' · ') : 'זו התחנה האחרונה'), late && h('p', { class: 'memo' }, `בקצב הזה הסיום יוצא אחרי ${S.settings.until}. סידור מכאן יתאים את הרשימה לזמן שנשאר.`),
      h('ol', {}, left.slice(1, 4).map(x => h('li', {}, h('span', { class: 'badge num' }, S.stops.indexOf(x) + 1), h('span', {}, x.name || x.addr))))),
    modeSwitch('full', 'מעבר למסלול שלם ב-Google Maps')));
}
const modeSwitch = (mode, text) => h('button', { class: 'text-btn switch', onclick: () => { S.settings.mode = mode; save(); render(); } }, text);

/** Whole route in Google Maps, up to 10 stops at a time, with a list to tick off on the way. */
function fullView(top, track) {
  const all = today(), size = 10, first = Math.floor(all.findIndex(s => s.status === 'todo') / size) * size, part = all.slice(first, first + size), open = part.filter(s => s.status === 'todo');
  const link = googleParts(open.filter(located), size)[0], last = first + part.length, plan = schedule();
  const set = (stops, status) => {
    stops.forEach(s => { s.status = status; status === 'todo' ? unlog(s) : logStop(s); });
    save(); render();
  };
  const close = status => { set(open, status); toast(status === 'done' ? 'סומנו כבוצעו' : 'התחנות שנשארו דולגו', 'ביטול', () => set(open, 'todo')); };
  const over = S.settings.until && (deadlineMs() ? plan.finish > deadlineMs() + 60000 : true);
  return h('main', { class: 'drive' }, h('div', { class: 'drive-in' }, top, track,
    h('section', { class: 'now' }, h('h2', { class: 'num', style: 'margin-top:0' }, all.length <= size ? 'המסלול שלך' : `תחנות ${first + 1} עד ${last}`),
      h('p', { class: 'addr num' }, `${count(open.length, 'נשארה תחנה אחת', 'תחנות לביצוע')} · ${all.length <= size ? 'סיום משוער' : 'כל המסלול עד'} ${clock(plan.finish)}`),
      driftText(plan) && h('p', { class: 'addr num' }, driftText(plan)),
      over && h('p', { class: 'memo' }, `בקצב הזה הסיום יוצא אחרי ${S.settings.until}`),
      link && h('a', { class: 'btn main', href: link.url, onclick: setOut, target: '_blank', rel: 'noopener' }, icon('nav'), 'פתיחה ב-Google Maps'),
      link && h('p', { class: 'hint', style: 'margin-top:10px' }, `Google Maps מראה את זמן הנסיעה עם הפקקים של עכשיו. להוסיף לו ${duration(open.filter(located).length * plan.mins * 60)} של עצירות.`),
      link && h('a', { class: 'btn', style: 'margin-top:10px', href: navLinks(open.find(located)).waze.replace('&navigate=yes', ''), target: '_blank', rel: 'noopener' }, 'בדיקת פקקים לתחנה הבאה ב-Waze')),
    h('ol', { class: 'ticks' }, part.map((s, i) => h('li', {}, h('button', { class: 'tick-row ' + s.status, 'aria-pressed': String(s.status === 'done'), onclick: () => set([s], s.status === 'todo' ? 'done' : 'todo') },
      h('span', { class: 'badge num' }, first + i + 1), h('span', { class: 'txt' }, h('b', {}, s.name || s.addr), h('small', {}, s.status === 'skipped' ? 'דולגה' : !located(s) ? 'לא נמצאה במפה, ולכן לא במסלול' : sideText(s) || s.addr)), h('span', { class: 'box' }, s.status === 'done' && icon('check')))))),
    h('div', { class: 'row act' }, h('button', { class: 'btn go', onclick: () => close('done') }, icon('check'), 'הכול בוצע'), h('button', { class: 'btn', onclick: () => close('skipped') }, 'דילוג על השאר')),
    last < all.length && h('p', { class: 'hint', style: 'margin-top:12px' }, `אחרי שתסמן את כולן ייפתחו התחנות הבאות (${all.length - last}).`),
    modeSwitch('single', 'מעבר לניווט תחנה אחר תחנה')));
}
const sideText = s => { const a = !s.approx && s.leg?.arrive; return a ? `כיוון ${a.heading}${a.side ? `, בצד ${a.side === 'right' ? 'ימין' : 'שמאל'}` : ''}` : ''; };

/* ---------- sheets ---------- */
function sheet(title, body, { tall } = {}) {
  const d = h('dialog', { class: tall ? 'tall' : '', 'aria-label': title }), close = () => new Promise(done => { d.classList.add('closing'); setTimeout(() => { document.body.append($('#toasts')); d.close(); d.remove(); done(); }, 170); });
  d.append(h('div', { class: 'sheet' }, h('header', {}, h('h2', {}, title), h('button', { class: 'icon-btn', 'aria-label': 'סגירה', onclick: close }, icon('x'))), ...body(close)));
  d.addEventListener('click', e => e.target === d && close());
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  document.body.append(d); d.showModal();
  return d;
}
// The iPhone keyboard covers the page instead of shrinking it, so open sheets are lifted above it.
// Never focus a field while a sheet slides in: the iPhone then scrolls to where it was, off screen.
function aboveKeyboard() {
  const v = visualViewport, hidden = innerHeight - v.height - v.offsetTop, up = innerHeight - v.height > 120 && v.scale < 1.05;
  for (const d of document.querySelectorAll('dialog[open]')) {
    d.style.marginBottom = up ? `${Math.max(0, hidden)}px` : '';
    d.style.maxHeight = up ? `${v.height - 64}px` : '';
  }
}
if (window.visualViewport) for (const t of ['resize', 'scroll']) visualViewport.addEventListener(t, aboveKeyboard);
function seg(options, value, pick) {
  const el = h('div', { class: 'seg' }, Object.entries(options).map(([k, t]) => h('button', { 'aria-pressed': String(k === value), onclick: e => { for (const b of el.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); pick(k); } }, t)));
  return el;
}
const field = (label, input) => h('label', { class: 'field' }, h('span', {}, label), input);
function cityInput(value, oninput) {
  const id = 'c' + uid();
  return h('div', {}, h('input', { class: 'input', list: id, value, placeholder: 'למשל: חיפה', autocomplete: 'off', oninput }), h('datalist', { id }, geo.cityNames().slice(0, 300).map(c => h('option', { value: c }))));
}

function pasteSheet() {
  geo.loadStops().then(() => refresh()).catch(() => toast('רשימת התחנות לא נטענה. בדוק חיבור לאינטרנט'));
  let mode = 'replace', date = '', items = [], city = mainCity() || '';
  const area = h('textarea', { class: 'input', placeholder: 'הדבק כאן רשימת תחנות מהמערכת,\nאו כתובות: כל כתובת בשורה', oninput: () => refresh() });
  // The iPhone asks with a small "Paste" bubble before any app may read what was copied. It cannot be
  // skipped, so it is only triggered from this button, next to an explanation.
  const tip = h('p', { class: 'hint', role: 'status' }), clip = h('div', { class: 'clip' });
  const TIP = 'האייפון יבקש אישור בבועה קטנה. לחץ בה על Paste (או "הדבק").';
  const clipBtn = h('button', { class: 'btn main', onclick: async () => {
    tip.textContent = 'עכשיו לחץ על הבועה Paste שליד האצבע'; tip.classList.add('now-tap');
    let text = '', failed = false;
    try { text = await navigator.clipboard.readText(); } catch { failed = true; }
    tip.classList.remove('now-tap');
    tip.textContent = failed ? 'לא הודבק. נסה שוב ולחץ על Paste, או לחץ לחיצה ארוכה בתיבה.' : text.trim() ? TIP : 'לא העתקת עדיין טקסט. העתק את הרשימה ונסה שוב.';
    if (text.trim()) { area.value = text; refresh(); }
  } }, icon('paste'), 'הדבקה');
  tip.textContent = TIP;
  const found = h('div', { class: 'found', role: 'status' }), extra = h('div', { class: 'field' });
  const go = h('button', { class: 'btn main' }, '');
  let extraKind = null;
  const chosen = () => items.filter(i => !date || i.date === date);
  function refresh() {
    items = parseList(area.value);
    const dates = [...new Set(items.map(i => i.date).filter(Boolean))];
    if (!dates.includes(date)) date = '';
    const noCity = items.some(i => !i.code && !geo.splitAddress(i.addr, '').city);
    const kind = dates.length > 1 ? 'd' + dates : noCity ? 'c' : '';
    if (kind !== extraKind) {
      extraKind = kind;
      extra.replaceChildren(...(kind[0] === 'd' ? [h('span', {}, 'ברשימה יש כמה תאריכים. איזה להוסיף?'), seg({ '': 'הכול', ...Object.fromEntries(dates.slice(0, 4).map(d => [d, d.slice(0, 5)])) }, date, v => { date = v; count(); })]
        : kind === 'c' ? [h('span', {}, 'באיזו עיר הכתובות?'), cityInput(city, e => { city = cleanLine(e.target.value); })] : []));
      extra.hidden = !kind;
    }
    count();
  }
  function count() {
    const c = chosen(), n = c.length, known = c.filter(i => i.code && geo.findByCode(i.code)).length;
    found.className = 'found' + (n ? '' : ' none');
    found.replaceChildren(...(n ? [icon('check'), (n === 1 ? 'זוהתה תחנה אחת' : `זוהו ${n} תחנות`) + (known ? `, ${known === n ? 'כולן' : known} עם מיקום מדויק` : '')] : [area.value.trim() ? 'לא זוהו תחנות בטקסט' : 'התחנות יזוהו לבד אחרי ההדבקה']));
    const blank = !area.value.trim();
    if (blank !== clip.hasChildNodes()) clip.replaceChildren(...(blank ? [clipBtn, tip] : []));
    clip.hidden = !blank; go.style.display = blank ? 'none' : '';
    go.disabled = !n; go.textContent = n > 1 ? `הוספת ${n} תחנות` : 'הוספה';
  }
  sheet('הדבקת רשימה', close => {
    go.onclick = async () => {
      const add = chosen().map(i => {
        const k = i.code && geo.findByCode(i.code);
        if (k) return fromStop(k, { phone: i.phone || '' });
        const a = i.addr ? geo.splitAddress(i.addr, city) : { city: '' };
        return newStop({ name: i.name || `תחנה ${i.code}`, addr: i.addr, code: i.code, city: a.city, phone: i.phone || '' });
      });
      if (city && extraKind === 'c') S.settings.city = city;
      // Unknown stop numbers most likely belong to the same city as the rest of the list
      const tally = {}; add.forEach(s => { if (s.city) tally[s.city] = (tally[s.city] || 0) + 1; });
      const guess = Object.entries(tally).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
      add.forEach(s => { s.city ||= guess; });
      if (mode === 'replace') { S.stops = add; S.driving = false; } else {
        const have = new Set(S.stops.filter(s => s.status === 'todo').map(s => s.code || s.addr + '|' + s.phone));
        S.stops.push(...add.filter(s => !have.has(s.code || s.addr + '|' + s.phone)));
      }
      unorder(); save();
      await close(); render(); scrollTo(0, 0);
    };
    return [clip, area, found, extra, S.stops.length > 0 && seg({ replace: 'במקום הרשימה הקיימת', add: 'בנוסף אליה' }, mode, v => { mode = v; }), go].filter(Boolean);
  });
  refresh();
}

/** Search for a bus stop or a free address; calls pick() with the choice. */
function searchBox(pick, placeholder) {
  const list = h('ul', { class: 'results' });
  const input = h('input', { class: 'input', type: 'search', name: 'stop-search', placeholder, autocomplete: 'off', enterkeyhint: 'done', oninput: show, onkeydown: e => { if (e.key === 'Enter' && cleanLine(input.value)) { const c = /^\d{4,6}$/.test(input.value.trim()) && geo.findByCode(input.value.trim()); pick(c ? { stop: c } : { text: cleanLine(input.value) }); } } });
  function show() {
    const q = cleanLine(input.value), rows = geo.searchStops(q, mainCity());
    const row = (ic, b, small, fn) => h('li', {}, h('button', { onclick: fn }, ic, h('span', {}, h('b', {}, b), h('small', {}, small))));
    list.replaceChildren(...(q && !/^\d+$/.test(q) ? [row(icon('nav'), q, 'שימוש ככתובת', () => pick({ text: q }))] : []), ...rows.map(s => row(icon('flag'), s.name, `תחנה ${s.code} · ${[s.street, s.city].filter(Boolean).join(', ')}`, () => pick({ stop: s }))));
  }
  geo.loadStops().then(show).catch(() => {});
  return { input, list };
}

function addSheet() {
  const box = searchBox(r => {
    if (r.stop) S.stops.push(fromStop(r.stop)); else { const a = geo.splitAddress(r.text, mainCity()); S.stops.push(newStop({ name: r.text, addr: r.text, city: a.city })); }
    unorder(); save(); render();
    toast(`נוספה: ${r.stop?.name || r.text}`); box.input.value = ''; box.list.replaceChildren(); box.input.focus();
  }, 'כתובת, שם תחנה או מספר תחנה');
  sheet('הוספת תחנות', close => [box.input, h('button', { class: 'btn', onclick: async () => { await close(); pasteSheet(); } }, icon('paste'), 'הדבקת רשימה שלמה'), box.list], { tall: true });
}

function pointSheet(which) {
  sheet(which === 'start' ? 'מאיפה יוצאים?' : 'איפה מסיימים?', close => {
    const set = async v => { S[which] = v; if (S.stops.some(s => s.status !== 'todo') || S.ordered) { unorder(); } save(); await close(); render(); };
    const box = searchBox(r => set(r.stop ? { mode: 'address', text: `${r.stop.name}, ${r.stop.city}`, lat: r.stop.lat, lng: r.stop.lng } : { mode: 'address', text: r.text }), 'או כתובת אחרת');
    const opts = which === 'start' ? [['me', 'המיקום שלי', { mode: 'gps' }]] : [['loop', 'איפה שהכי מהיר', { mode: 'any' }], ['back', 'חזרה לנקודת היציאה', { mode: 'return' }]];
    return [...opts.map(([ic, t, v]) => h('button', { class: 'btn' + (S[which].mode === v.mode ? ' main' : ''), onclick: () => set(v) }, icon(ic), t)), box.input, box.list];
  }, { tall: true });
}

function departSheet() {
  sheet('מתי נוסעים?', close => {
    const from = h('input', { class: 'input num', type: 'time', value: S.settings.depart }), to = h('input', { class: 'input num', type: 'time', value: S.settings.until });
    const set = async (depart, until) => {
      const changed = until !== S.settings.until;
      Object.assign(S.settings, { depart, until });
      if (changed) unorder();
      save(); await close(); render();
    };
    return [field('יציאה (ריק = עכשיו)', from), field('חייב לסיים עד (ריק = בלי הגבלה)', to),
      h('p', { class: 'hint' }, 'עם שעת סיום, האפליקציה בוחרת כמה שיותר תחנות שמספיקים, ומשאירה את השאר ליום אחר. הזמנים משוערים, לפי עומס רגיל באותן שעות.'),
      h('div', { class: 'row' }, h('button', { class: 'btn main', onclick: () => set(from.value, to.value) }, 'שמירה'), h('button', { class: 'btn', onclick: () => set('', '') }, 'עכשיו, בלי הגבלה'))];
  });
}

/* ---------- day summary ---------- */
const dayKey = (at = Date.now()) => new Date(at).toLocaleDateString('sv');
const dayLog = key => S.log.filter(e => dayKey(e.at) === key).sort((a, b) => a.at - b.at);
const dayPace = key => measureDay(dayLog(key), S.starts.filter(x => dayKey(x.at) === key));
function unlog(s) { S.log = S.log.filter(e => e.id !== s.id || dayKey(e.at) !== dayKey()); }
function logStop(s) {
  unlog(s);
  S.log = [...S.log.filter(e => e.at > Date.now() - 30 * 864e5), { id: s.id, name: s.name || s.addr, code: s.code, city: s.city, status: s.status, at: Date.now(), drive: s.leg && located(s) ? Math.round(driveMs(s.leg.sec, Date.now()) / 1000) : 0, plan: stopMin() }];
}
function summaryText(key) {
  const all = dayLog(key), done = all.filter(e => e.status === 'done'), skipped = all.filter(e => e.status === 'skipped'), open = key === dayKey() ? S.stops.filter(s => s.status === 'todo' || s.status === 'later') : [];
  const label = e => [e.name || e.addr, e.code && `תחנה ${e.code}`, e.city && !(e.name || '').includes(e.city) && e.city].filter(Boolean).join(', ');
  return [`סיכום יום ${key.split('-').reverse().join('.')}`, `${count(done.length, 'תחנה אחת בוצעה', 'תחנות בוצעו')}${done.length > 1 ? `, מ-${clock(done[0].at)} עד ${clock(done[done.length - 1].at)}` : ''}`,
    ...done.map((e, i) => `${i + 1}. ${clock(e.at)} ${label(e)}`),
    ...(skipped.length ? ['', `דולגו (${skipped.length}):`, ...skipped.map(e => `- ${clock(e.at)} ${label(e)}`)] : []),
    ...(open.length ? ['', `נשארו (${open.length}):`, ...open.map(s => `- ${label(s)}`)] : [])].join('\n');
}
const paceTitle = v => !v ? '' : v.kind === 'even' ? 'עבדת בקצב הצפוי' : v.kind === 'fast' ? `עבדת מהר ב-${v.pct}% מהצפוי` : `עבדת לאט ב-${v.pct}% מהצפוי`;
const minutes = sec => `${(sec / 60).toFixed(1).replace('.0', '')} דק׳`;
/** The private part of the day summary: pace against the plan and against earlier days. */
function paceCard(key) {
  const day = dayPace(key), v = verdict(day);
  if (!v) return h('p', { class: 'hint' }, 'מדד הקצב יופיע כשתסמן לפחות 3 תחנות תוך כדי העבודה.');
  const before = [...new Set(S.log.map(e => dayKey(e.at)))].filter(k => k < key).sort().slice(-5).map(dayPace).filter(d => d.n >= 3);
  const usual = before.length ? before.reduce((a, d) => a + d.perStop * d.n, 0) / before.reduce((a, d) => a + d.n, 0) : null, gap = usual == null ? 0 : day.perStop - usual;
  const row = (label, value, sub) => h('div', {}, h('dt', {}, label), h('dd', { class: 'num' }, h('b', {}, value), sub && h('small', {}, sub)));
  return h('section', { class: 'pace ' + v.kind }, h('h3', {}, paceTitle(v)),
    h('dl', {}, row('זמן עבודה', duration(day.real), `צפוי: ${duration(day.want)}`),
      row('ממוצע בתחנה', minutes(day.perStop), usual == null ? '' : Math.abs(gap) < 12 ? `כמו בימים הקודמים (${minutes(usual)})` : `${gap < 0 ? 'מהר' : 'לאט'} מהימים הקודמים (${minutes(usual)})`),
      day.breaks > 0 && row('הפסקות ועיכובים', duration(day.breaks), 'לא נספרו בקצב'),
      day.slowest && day.slowest.sec > Math.max(300, day.perStop * 2) && row('התחנה הארוכה ביותר', minutes(day.slowest.sec), day.slowest.name)),
    h('p', { class: 'hint' }, day.together ? 'חלק מהתחנות סומנו יחד, לכן הממוצע פחות מדויק. ' : '', 'המדד הזה רק בשבילך ולא נכלל בשליחה.'));
}
function summarySheet() {
  const days = [...new Set(S.log.map(e => dayKey(e.at)))].sort().reverse().slice(0, 4);
  sheet('סיכום יום', () => {
    if (!days.length) return [h('p', { class: 'hint' }, 'הסיכום יתמלא כשתסמן תחנות כ"בוצע" או "דילוג" בזמן הנסיעה.')];
    let key = days[0];
    const text = h('div', { class: 'report num' }), wa = h('a', { class: 'btn main', target: '_blank', rel: 'noopener' }, 'שליחה ב-WhatsApp');
    const pace = h('div', {});
    const draw = () => { const t = summaryText(key); pace.replaceChildren(paceCard(key)); text.textContent = t; wa.href = 'https://wa.me/?text=' + encodeURIComponent(t); };
    draw();
    return [days.length > 1 && seg(Object.fromEntries(days.map(d => [d, d === dayKey() ? 'היום' : d.slice(8) + '.' + d.slice(5, 7)])), key, v => { key = v; draw(); }), pace, text, wa,
      h('button', { class: 'btn', onclick: async () => { try { await navigator.clipboard.writeText(text.textContent); toast('הסיכום הועתק'); } catch { toast('ההעתקה לא הצליחה'); } } }, icon('paste'), 'העתקה')].filter(Boolean);
  });
}

function stopSheet(s) {
  if (work) return;
  sheet(s.name || s.addr || 'תחנה', close => {
    const links = navLinks(s), out = { target: '_blank', rel: 'noopener' };
    const name = h('input', { class: 'input', value: s.name }), phone = h('input', { class: 'input', type: 'tel', value: s.phone, dir: 'ltr' }), note = h('textarea', { class: 'input short', value: s.note, placeholder: 'קוד לבניין, קומה, הערה…' });
    const addr = h('input', { class: 'input', value: s.addr, placeholder: 'רחוב ומספר, עיר' });
    const i = S.stops.indexOf(s);
    const move = async by => { await close(); S.stops.splice(i, 1); S.stops.splice(i + by, 0, s); remeasure(); };
    return [
      h('div', { class: 'row' }, Object.keys(APPS).map(k => h('a', { class: 'btn', style: 'font-size:15px;padding:0 8px', href: links[k], ...out }, APPS[k]))),
      s.status === 'later' ? h('button', { class: 'btn main', onclick: async () => { s.pin = true; await close(); order(); } }, icon('check'), 'להכניס להיום בכל זאת')
        : s.status !== 'todo' && h('button', { class: 'btn', onclick: async () => { s.status = 'todo'; unlog(s); await close(); remeasure(); } }, icon('loop'), 'החזרה לרשימת הביצוע'),
      field('שם', name), field('כתובת', addr), field('טלפון', phone), field('הערה', note),
      h('button', { class: 'btn main', onclick: async () => {
        const a = cleanLine(addr.value), moved = a !== s.addr;
        Object.assign(s, { name: cleanLine(name.value) || a || s.name, phone: phone.value.replace(/[^\d+*#]/g, ''), note: note.value.trim() });
        if (moved) { Object.assign(s, { addr: a, city: geo.splitAddress(a, s.city).city, code: '', lat: null, lng: null, approx: false }); unorder(); }
        save(); await close(); render();
      } }, 'שמירה'),
      s.status !== 'later' && today().length > 1 && h('div', { class: 'row' }, h('button', { class: 'btn', disabled: i === 0, onclick: () => move(-1) }, 'הקדמה'), h('button', { class: 'btn', disabled: i === today().length - 1, onclick: () => move(1) }, 'דחייה')),
      h('button', { class: 'btn bad', onclick: async () => { await close(); S.stops.splice(S.stops.indexOf(s), 1); if (!S.stops.length) { unorder(); S.driving = false; } remeasure(); toast('התחנה נמחקה', 'ביטול', () => { S.stops.splice(Math.min(i, S.stops.length), 0, s); remeasure(); }); } }, icon('trash'), 'מחיקה'),
    ].filter(Boolean);
  });
}

/** Start the same list over, or delete it. Both can be undone. */
function resetSheet() {
  const run = async (close, change, msg) => {
    const old = JSON.stringify(S);
    change(); S.driving = false; unorder(); home = null;
    await close(); save(); render(); scrollTo(0, 0);
    toast(msg, 'ביטול', () => { S = JSON.parse(old); save(); render(); });
  };
  sheet('איפוס המסלול', close => [
    h('button', { class: 'btn', onclick: () => run(close, () => S.stops.forEach(s => { if (s.status === 'done' || s.status === 'skipped') { s.status = 'todo'; unlog(s); } }), 'הסימונים נוקו') }, icon('loop'), 'להתחיל מחדש עם אותן תחנות'),
    h('p', { class: 'hint' }, 'מוחק את כל סימוני הביצוע של היום מהמסלול ומסיכום היום. התחנות נשארות.'),
    h('button', { class: 'btn bad', onclick: () => run(close, () => { S.stops = []; }, 'המסלול נמחק') }, icon('trash'), 'למחוק את המסלול'),
    h('p', { class: 'hint' }, 'מוחק את כל התחנות. סיכום היום והמסלולים השמורים נשארים.')]);
}

function shareSheet() {
  sheet('עוד אפשרויות', close => [
    h('button', { class: 'btn', onclick: async () => { await close(); summarySheet(); } }, icon('check'), 'סיכום יום'),
    h('button', { class: 'btn', onclick: async () => { const t = today().map((s, i) => `${i + 1}. ${[s.name, s.addr !== s.name && s.addr, s.city && !s.name.includes(s.city) && s.city].filter(Boolean).join(', ')}`).join('\n'); try { await navigator.clipboard.writeText(t); toast('הרשימה הועתקה'); } catch { toast('ההעתקה לא הצליחה'); } close(); } }, icon('paste'), 'העתקת הרשימה המסודרת'),
    todo().length > 0 && h('button', { class: 'btn', onclick: async () => { await close(); order(); } }, icon('loop'), 'סידור מחדש'),
    h('button', { class: 'btn', onclick: async () => { await close(); resetSheet(); } }, icon('trash'), 'איפוס המסלול'),
    todo().some(located) && h('p', { class: 'hint' }, 'כל המסלול ב-Google Maps. אפשר עד 10 תחנות בכל קישור:'),
    ...googleParts(todo().filter(located)).map(p => h('a', { class: 'btn', href: p.url, target: '_blank', rel: 'noopener' }, p.from === p.to ? `תחנה ${p.from}` : `תחנות ${p.from} עד ${p.to}`)),
  ].filter(Boolean));
}

function saveRoute() {
  sheet('שמירת המסלול', close => {
    const name = h('input', { class: 'input', value: `${mainCity() || 'מסלול'} ${new Date().toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric' })}` });
    return [field('שם המסלול', name), h('button', { class: 'btn main', onclick: () => {
      S.saved.unshift({ id: uid(), name: cleanLine(name.value) || 'מסלול', at: Date.now(), start: { ...S.start }, end: { ...S.end }, stops: S.stops.map(s => ({ ...s, status: 'todo', leg: null, pin: false })) });
      save(); close(); toast('המסלול נשמר');
    } }, 'שמירה')];
  });
}

function savedSheet() {
  sheet('מסלולים שמורים', close => {
    const list = h('div'), keep = h('button', { class: 'btn', onclick: backup }, 'גיבוי לקובץ');
    const draw = () => { keep.disabled = !S.saved.length; list.replaceChildren(...(S.saved.length ? S.saved.map(r => h('div', { class: 'saved' },
      h('button', { onclick: async () => { S.stops = r.stops.map(s => newStop({ ...s, id: uid(), status: 'todo', leg: null })); S.start = { ...r.start }; S.end = { ...r.end }; unorder(); S.driving = false; save(); await close(); render(); scrollTo(0, 0); toast(`נטען: ${r.name}`); } }, h('b', {}, r.name), h('small', {}, `${r.stops.length === 1 ? 'תחנה אחת' : r.stops.length + ' תחנות'} · ${new Date(r.at).toLocaleDateString('he-IL')}`)),
      h('button', { class: 'icon-btn', 'aria-label': `מחיקת ${r.name}`, onclick: () => { const i = S.saved.indexOf(r); S.saved.splice(i, 1); save(); draw(); toast('המסלול נמחק', 'ביטול', () => { S.saved.splice(i, 0, r); save(); draw(); }); } }, icon('trash'))))
      : [h('p', { class: 'hint' }, 'עוד אין מסלולים שמורים. אפשר לשמור מסלול מהרשימה, או לייבא קובץ מהאפליקציה הישנה.')])); };
    draw();
    const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => { try { const n = importRoutes(JSON.parse(await file.files[0].text())); save(); draw(); toast(!n ? 'המסלולים האלה כבר שמורים' : n === 1 ? 'יובא מסלול אחד' : `יובאו ${n} מסלולים`); } catch { toast('הקובץ לא מתאים'); } file.value = ''; } });
    return [list, file, h('div', { class: 'row' }, keep, h('button', { class: 'btn', onclick: () => file.click() }, 'ייבוא מקובץ'))];
  });
}

async function backup() {
  const f = new File([JSON.stringify({ app: 'zariz', v: 1, saved: S.saved })], `zariz-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [f] })) return navigator.share({ files: [f] }).catch(() => {});
  const a = h('a', { href: URL.createObjectURL(f), download: f.name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Accepts this app's backup and the export file of the older app. */
export function importRoutes(data) {
  const str = v => typeof v === 'string' ? v.slice(0, 300) : '', at = p => isNum(p?.lat) && isNum(p?.lng) ? { lat: p.lat, lng: p.lng } : {};
  const point = (p, modes, def) => modes.includes(p?.mode) ? { mode: p.mode, ...(p.mode === 'address' ? { text: str(p.text), ...at(p) } : {}) } : { mode: def };
  const old = Array.isArray(data), rows = old ? data : data?.app === 'zariz' ? data.saved : null;
  if (!Array.isArray(rows)) throw new Error('format');
  const have = new Set(S.saved.map(r => r.id)), add = [];
  for (const r of rows) {
    let stops, start = { mode: 'gps' }, end = { mode: 'any' }; const city = str(r?.settings?.city);
    if (!old) { stops = (r.stops || []).map(s => newStop({ name: str(s.name), addr: str(s.addr), city: str(s.city), code: str(s.code), phone: str(s.phone), note: str(s.note), approx: !!s.approx, ...at(s) })); start = point(r.start, ['gps', 'address'], 'gps'); end = point(r.end, ['any', 'return', 'address'], 'any'); }
    else if (r.route?.length) {
      const o = r.route.find(p => p.isOrigin && !p.isLive); if (o) start = { mode: 'address', text: str(o.name), ...at(o) };
      stops = r.route.filter(p => !p.isOrigin).map(p => newStop({ name: str(p.name), addr: str(p.name), city, ...at(p) }));
    } else stops = (r.stops || []).map(t => { const [name, addr, code] = str(t).split('||'); return newStop({ name, addr: addr || name, code: (code || '').replace(/\D/g, ''), city }); });
    const id = str(r.id) || uid();
    if (stops.length && !have.has(id)) { have.add(id); add.push({ id, name: str(r.name) || 'מסלול', at: isNum(r.at) ? r.at : Date.parse(r.savedAt) || Date.now(), start, end, stops }); }
  }
  S.saved.unshift(...add);
  return add.length;
}

function settingsSheet() {
  const set = (k, v) => { S.settings[k] = v; save(); render(); };
  sheet('הגדרות', () => {
    const mins = h('b', { class: 'num' }), label = h('span', {}), note = h('p', { class: 'hint' }), show = () => {
      const m = measured();
      mins.textContent = `${S.settings.service} דק׳`; label.textContent = S.settings.auto ? 'עד שיימדד ממוצע' : 'זמן קבוע';
      note.textContent = m ? `הממוצע שנמדד אצלך: ${m} דק׳ לתחנה, כולל חניה והליכה.` : 'הממוצע יימדד לבד. הוא יופיע ביום שאחרי יום עבודה עם 5 תחנות לפחות.';
    }; show();
    const add = d => () => { set('service', Math.max(0, Math.min(60, S.settings.service + d))); show(); };
    return [h('div', { class: 'field' }, h('span', {}, 'איך נוסעים'), seg({ full: 'מסלול שלם בגוגל', single: 'תחנה אחר תחנה' }, S.settings.mode, v => set('mode', v))),
      h('div', { class: 'field' }, h('span', {}, 'אפליקציה לניווט תחנה אחר תחנה'), seg({ waze: 'Waze', google: 'Google', apple: 'Apple' }, S.settings.nav, v => set('nav', v))),
      h('div', { class: 'field' }, h('span', {}, 'זמן בכל תחנה'), seg({ auto: 'הממוצע שלי', fixed: 'זמן קבוע' }, S.settings.auto ? 'auto' : 'fixed', v => { set('auto', v === 'auto'); show(); }), note),
      h('div', { class: 'setting' }, label, h('div', { class: 'stepper' }, h('button', { onclick: add(-1), 'aria-label': 'פחות' }, '−'), mins, h('button', { onclick: add(1), 'aria-label': 'יותר' }, '+'))),
      h('div', { class: 'field' }, h('span', {}, 'להגיע מהצד של הכביש שבו נמצאת התחנה'), seg({ on: 'כן', off: 'לא משנה' }, S.settings.side ? 'on' : 'off', v => { unorder(); set('side', v === 'on'); })),
      h('div', { class: 'field' }, h('span', {}, 'עיר קבועה, לכתובות בלי עיר'), cityInput(S.settings.city, e => { S.settings.city = cleanLine(e.target.value); save(); })),
      h('div', { class: 'field' }, h('span', {}, 'מראה'), seg({ auto: 'לפי הטלפון', light: 'בהיר', dark: 'כהה' }, S.settings.theme, v => set('theme', v))),
      h('p', { class: 'hint' }, 'הרשימות נשמרות רק בטלפון שלך. לחישוב המסלול נשלחים הכתובות והמיקומים לשירותי המפות OpenStreetMap ו-OSRM. טלפונים והערות לא נשלחים.', h('br'), geo.stopsDate() && `תחנות אוטובוס: משרד התחבורה, ${geo.stopsDate().split('-').reverse().join('.')}`)];
  });
}

/* ---------- start ---------- */
render();
geo.loadStops().catch(() => {});
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.ordered && !work && !$('dialog[open]') && !$('.dragging')) render(); });
// Keeps the finish time current while the drive screen is open
setInterval(() => { if (!document.hidden && S.driving && todo().length && !work && !$('dialog[open]')) render(); }, 60000);
// iPhones ignore the no-zoom setting in some cases, so the pinch itself is cancelled too. The map has its own zoom.
for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, e => e.preventDefault(), { passive: false });
addEventListener('load', drawMap);
navigator.storage?.persist?.().catch?.(() => {});
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
