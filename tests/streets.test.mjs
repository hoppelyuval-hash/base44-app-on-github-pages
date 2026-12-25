import test from 'node:test';
import assert from 'node:assert/strict';
import { readStreet, facing, walkSec, crossingCheck } from '../js/streets.js';
import { planWalks } from '../js/optimize.js';

// A street running east-west at latitude 32
const answer = (type, extratags = {}, name = 'הרצל') => ({ osm_type: 'way', category: 'highway', type, name, extratags, geojson: { type: 'LineString', coordinates: [[35, 32], [35.002, 32]] } });
const north = { lat: 32.00006, lng: 35.001 }, south = { lat: 31.99994, lng: 35.0011 };
const cross = (type, tags) => facing(readStreet(north, answer(type, tags)), readStreet(south, answer(type, tags)));

test('crossing is suggested only on a small two-way street', () => {
  assert.equal(cross('residential'), true);
  assert.equal(cross('tertiary', { lanes: '2', maxspeed: '50' }), true);
  assert.equal(cross('tertiary', { oneway: 'yes' }), false); // divided road
  assert.equal(cross('tertiary', { lanes: '4' }), false);
  assert.equal(cross('residential', { maxspeed: '70' }), false);
  assert.equal(cross('secondary'), false);
  assert.equal(cross('primary'), false);
});

test('unclear map data never leads to crossing', () => {
  assert.equal(readStreet(north, {}).ok, false);
  assert.equal(readStreet(north, { ...answer('residential'), name: '' }).ok, false);
  const far = { lat: 32.001, lng: 35.001 };
  assert.equal(readStreet(far, answer('residential')).ok, false);
  const same = readStreet(north, answer('residential'));
  assert.equal(facing(same, same), false); // both on one side
  assert.equal(facing(same, readStreet(south, answer('residential', {}, 'ויצמן'))), false);
});

test('no answer from the map service means no crossing, and it is not asked again', async () => {
  let calls = 0;
  const check = crossingCheck(14, async () => { calls++; throw new Error('offline'); });
  assert.equal(await check(north, south), false);
  assert.equal(await check(south, north), false);
  assert.equal(calls, 1);
});

test('a walk is chosen only when it saves at least a minute after walking', async () => {
  // 0 start, 1 and 2 face each other with a long way round between them, 3 is further on
  const far = 400, cost = [[0, 60, far, 200], [far, 0, far, 100], [far, far, 0, far], [far, 100, far, 0]];
  const plan = (sec, allowed = true) => planWalks([0, 1, 3, 2], cost, { start: 0, pairs: [{ park: 1, foot: 2, sec }, { park: 2, foot: 1, sec }], allowed: async () => allowed });
  const yes = await plan(walkSec(30));
  assert.deepEqual(yes.chosen.map(p => [p.park, p.foot]), [[1, 2]]);
  assert.deepEqual(yes.order, [0, 1, 3]);
  assert.equal((await plan(350)).chosen.length, 0);
  const no = await plan(60, false);
  assert.equal(no.chosen.length, 0);
  assert.deepEqual(no.order, [0, 1, 3, 2]);
});
