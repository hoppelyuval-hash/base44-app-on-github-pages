import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseList } from '../js/parse.js';
import { solve, solveWithin, pathCost, serveOnTheWay } from '../js/optimize.js';
import * as geo from '../js/geo.js';
import { navLinks, googleParts } from '../js/links.js';

geo.useStops(JSON.parse(fs.readFileSync(new URL('../data/stops.json', import.meta.url))));

test('work list: name and number on one line, or on separate lines', () => {
  const block = sep => `אלון/ברוש${sep}מס. 10001\nכתובת: אלון 3\nתאריך לביצוע: 1.2.2030\nסוג קריאה: שאלון ביקורת\nמתחלף - צפון\nדיווח\n`;
  for (const sep of ['   \t ', '\n']) {
    const r = parseList(block(sep) + block(sep).replace('10001', '10002').replace('אלון/', 'גפן/'));
    assert.deepEqual(r.map(x => [x.name, x.code, x.addr, x.date]), [['אלון/ברוש', '10001', 'אלון 3', '01.02.2030'], ['גפן/ברוש', '10002', 'אלון 3', '01.02.2030']]);
  }
});
test('address list: numbering, phones, duplicates, bare stop numbers', () => {
  const r = parseList('1. הרצל 10, חיפה 050-123-4567\n- שדרות הנשיא 5 חיפה\n\n- שדרות הנשיא 5 חיפה\n51437\n12 הגפן');
  assert.deepEqual(r.map(x => [x.addr, x.code, x.phone]), [['הרצל 10, חיפה', '', '0501234567'], ['שדרות הנשיא 5 חיפה', '', ''], ['', '51437', ''], ['12 הגפן', '', '']]);
  assert.deepEqual(parseList(''), []);
});
test('cities are recognised', () => {
  assert.deepEqual(geo.splitAddress('הרצל 10, חיפה', 'נשר'), { street: 'הרצל 10', city: 'חיפה' });
  assert.equal(geo.splitAddress('הרצל 10 תל אביב', '').city, 'תל אביב יפו');
  assert.equal(geo.splitAddress('הרצל 10, קריית אתא', '').city, 'קרית אתא');
  assert.deepEqual(geo.splitAddress('שדרות ירושלים', 'חולון'), { street: 'שדרות ירושלים', city: 'חולון' });
});
test('order matches brute force, including one-way costs and fixed ends', () => {
  let s = 3; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const perms = a => a.length < 2 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map(p => [x, ...p]));
  for (let k = 0; k < 12; k++) {
    const n = 7, c = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => i === j ? 0 : 10 + rnd() * 90));
    for (const o of [{}, { start: 0 }, { start: 0, end: 6 }, { end: 2 }]) {
      const got = solve(c, { ...o, budgetMs: 60 });
      assert.deepEqual([...got].sort(), [0, 1, 2, 3, 4, 5, 6]);
      if (o.start != null) assert.equal(got[0], o.start);
      if (o.end != null) assert.equal(got.at(-1), o.end);
      const best = Math.min(...perms([...Array(n).keys()]).filter(p => (o.start == null || p[0] === o.start) && (o.end == null || p.at(-1) === o.end)).map(p => pathCost(p, c)));
      assert.ok(Math.abs(pathCost(got, c) - best) < 1e-6, `got ${pathCost(got, c)} best ${best}`);
    }
  }
});
test('small and large lists', () => {
  assert.deepEqual(solve([[0]], { start: 0 }), [0]);
  assert.deepEqual(solve([[0, 1], [1, 0]], { start: 0, end: 1 }), [0, 1]);
  const pts = Array.from({ length: 90 }, (_, i) => [Math.sin(i * 12.9) * 50, Math.cos(i * 78.2) * 50]);
  const c = pts.map(a => pts.map(b => Math.hypot(a[0] - b[0], a[1] - b[1]))), t = Date.now(), r = solve(c, { start: 0 });
  assert.equal(new Set(r).size, 90);
  assert.ok(Date.now() - t < 2500, 'took ' + (Date.now() - t));
});
test('links: exact uses coordinates, approximate uses the address, parts never repeat a stop', () => {
  assert.match(navLinks({ lat: 1.5, lng: 2.5 }).waze, /ll=1.5,2.5/);
  assert.match(decodeURIComponent(navLinks({ lat: 1, lng: 2, approx: true, addr: 'הרצל 10', city: 'חיפה' }).google), /destination=הרצל 10, חיפה/);
  assert.deepEqual(googleParts(Array.from({ length: 21 }, (_, i) => ({ lat: i, lng: i }))).map(p => [p.from, p.to]), [[1, 10], [11, 20], [21, 21]]);
});
test('deadline: keeps as many stops as possible, never breaks the limit, always keeps must-stops', () => {
  let s = 11; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const subsets = a => a.reduce((r, x) => r.concat(r.map(y => [...y, x])), [[]]);
  let optimal = 0, runs = 0;
  for (let k = 0; k < 10; k++) {
    const p = Array.from({ length: 8 }, () => [rnd() * 100, rnd() * 100]), c = p.map(a => p.map(b => Math.hypot(a[0] - b[0], a[1] - b[1]) + rnd() * 5));
    for (const limit of [90, 170]) {
      const fits = o => pathCost(o, c) + (o.length - 1) * 5 <= limit;
      const { order, left } = solveWithin(c, fits, { start: 0, budgetMs: 150 });
      assert.ok(order.length === 1 || fits(order)); assert.equal(order[0], 0); assert.equal(order.length + left.length, 8);
      const best = Math.max(...subsets([1, 2, 3, 4, 5, 6, 7]).filter(x => { const i = [0, ...x], r = solve(i.map(a => i.map(b => c[a][b])), { start: 0, budgetMs: 4 }).map(j => i[j]); return fits(r); }).map(x => x.length + 1));
      runs++; if (order.length === best) optimal++; assert.ok(order.length >= best - 1, `${order.length} of ${best}`);
      const m = solveWithin(c, fits, { start: 0, must: [7], budgetMs: 60 }); assert.ok(m.order.includes(7));
    }
  }
  assert.ok(optimal >= runs * .9, `${optimal}/${runs} optimal`);
});
test('deadline: everything fits, nothing fits, large list', () => {
  const p = Array.from({ length: 60 }, (_, i) => [Math.sin(i * 12.9) * 50, Math.cos(i * 78.2) * 50]), c = p.map(a => p.map(b => Math.hypot(a[0] - b[0], a[1] - b[1])));
  assert.equal(solveWithin(c, () => true, { start: 0 }).left.length, 0);
  assert.deepEqual(solveWithin(c, o => o.length <= 1, { start: 0 }).order, [0]);
  const t = Date.now(), r = solveWithin(c, o => pathCost(o, c) <= 250, { start: 0, end: 1 });
  assert.ok(pathCost(r.order, c) <= 250 && r.order.at(-1) === 1 && r.left.length > 0); assert.ok(Date.now() - t < 3000, 'took ' + (Date.now() - t));
});

test('serves a stop on the first pass instead of coming back to it', () => {
  // A divided road: 1 and 2 are passed on the way down to 3, then the route returns up past 4 and turns round again to 5
  const at = [0, 10, 20, 30, 80, 125], n = 120; // positions along a loop of 120 seconds
  const cost = at.map(a => at.map(b => (((b % n) - (a % n)) + n) % n));
  const order = serveOnTheWay([0, 3, 4, 1, 2, 5], cost, { start: 0 });
  assert.ok(order.indexOf(1) < order.indexOf(3) && order.indexOf(2) < order.indexOf(3));
  assert.deepEqual([...order].sort(), [0, 1, 2, 3, 4, 5]);
  assert.ok(pathCost(order, cost) <= pathCost([0, 3, 4, 1, 2, 5], cost) + 5);
});
