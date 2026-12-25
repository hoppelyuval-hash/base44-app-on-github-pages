import test from 'node:test';
import assert from 'node:assert/strict';
import { measureDay, learnedMinutes, verdict } from '../js/pace.js';
const M = 60000, tick = (min, o = {}) => ({ at: min * M, status: 'done', drive: 180, plan: 2, name: 't' + min, ...o });
const run = (gap, n = 10) => measureDay(Array.from({ length: n }, (_, i) => tick((i + 1) * gap)), [{ at: 0 }]);

test('pace: as planned, slow and fast days', () => {
  assert.equal(verdict(run(5)).kind, 'even');
  assert.deepEqual([verdict(run(7)).kind, verdict(run(7)).pct, run(7).perStop], ['slow', 40, 240]);
  assert.equal(verdict(run(4)).kind, 'fast');
  assert.equal(verdict(run(5, 2)), null);
});
test('pace: a lunch break is not slow work', () => {
  const d = measureDay([tick(5), tick(10), tick(60), tick(65)], [{ at: 0 }]);
  assert.equal(d.breaks, 45 * 60);
  assert.equal(verdict(d).kind, 'even');
  assert.equal(d.perStop, 120);
});
test('pace: stops ticked together at the end are judged as one stretch', () => {
  const d = measureDay(Array.from({ length: 10 }, () => tick(50)), [{ at: 0 }]);
  assert.deepEqual([d.n, d.breaks, d.perStop, verdict(d).kind, d.together], [10, 0, 120, 'even', true]);
});
test('pace: no start time, old entries and a second route', () => {
  assert.equal(measureDay(Array.from({ length: 5 }, () => tick(50)), []).n, 0);
  assert.equal(verdict(measureDay([{ at: M, status: 'done' }, { at: 9 * M, status: 'done' }], [])), null);
  const two = measureDay([tick(5), tick(10), tick(305), tick(310)], [{ at: 0 }, { at: 300 * M }]);
  assert.deepEqual([two.breaks, two.real], [0, 20 * 60]);
});
test('pace: skipped stops count the drive only, and the average needs enough stops', () => {
  assert.equal(measureDay([tick(3, { status: 'skipped' }), tick(8)], [{ at: 0 }]).perStop, 120);
  assert.equal(learnedMinutes([run(6, 4)]), null);
  assert.equal(learnedMinutes([run(6, 10)]), 3);
});
test('pace: ticking everything right after setting out is not a measurement', () => {
  const d = measureDay(Array.from({ length: 10 }, (_, i) => tick(.1 + i * .01)), [{ at: 0 }]);
  assert.deepEqual([verdict(d), learnedMinutes([d])], [null, null]);
});
