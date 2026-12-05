import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  directionTerms,
  serviceStart,
  indexTripUpdates,
  applyRealtime,
  buildPassages,
  minutesLeft,
  upcomingPassages,
  cancelledPassages,
  routeOf,
} from '../src/departures.js';
import { decodeFeed } from '../src/gtfs-rt.js';
import {
  NOW,
  TRIP_UPDATES,
  encodeFeed,
  paris,
  passage,
  fixturePassages,
  GTFS_ZIP,
} from './helpers/fixtures.js';
import { readGtfs } from '../src/gtfs.js';
import { groupStops } from '../src/network.js';

const MINUTE = 60 * 1000;
const index = (tripUpdates) => indexTripUpdates(decodeFeed(encodeFeed({ tripUpdates })));

test('GTFS times count from noon minus 12 hours, even when the clocks change', () => {
  assert.equal(serviceStart('20261205'), Date.parse('2026-12-04T23:00:00Z'));
  // 25 October 2026: back to winter time at 03:00. Noon minus 12 hours is
  // 01:00 summer time, not midnight.
  assert.equal(serviceStart('20261025'), Date.parse('2026-10-24T23:00:00Z'));
  // The time of the fixture is 12:10:26 of the service day of the 5th.
  assert.equal(paris('12:10:26'), NOW);
  assert.deepEqual(directionTerms('Jules Verne | Hôpital de La Source'), [
    'jules verne',
    'hopital de la source',
  ]);
  assert.deepEqual(directionTerms(''), []);
});

test('real time: the estimate of the platform closest to the timetable', () => {
  const scheduled = paris('12:40');
  const at = (minutes) => (scheduled + minutes * MINUTE) / 1000;
  const REP = 'ORLEANS:StopArea:TREPUB1';
  const GAUL = 'ORLEANS:StopArea:TGAULA1';
  const ROYAL = 'ORLEANS:StopArea:TROYAL1';
  const updates = index([
    {
      // A loop calls twice at one platform; TAO sends times, no delay.
      tripId: '1',
      stops: [
        { stopId: REP, time: at(-40) },
        { stopId: GAUL, time: at(-5) },
        { stopId: REP, time: at(3) },
        { stopId: REP, time: at(2) },
      ],
    },
    { tripId: '2', cancelled: true },
    // A skipped platform: TAO still sends its time.
    { tripId: '3', stops: [{ stopId: REP, skipped: true }] },
    // The platform before gives its delay to one without an estimate (a
    // feed that sends delays).
    { tripId: '4', stops: [{ stopId: GAUL, time: at(-5), delay: 30 }] },
  ]);
  assert.deepEqual(applyRealtime(updates.get('1'), REP, scheduled, NOW), {
    at: scheduled + 2 * MINUTE,
    realtime: true,
    cancelled: false,
    passed: false,
  });
  assert.equal(applyRealtime(updates.get('2'), REP, scheduled, NOW).cancelled, true);
  // A cancelled trip of today says nothing of tomorrow.
  assert.equal(
    applyRealtime(updates.get('2'), REP, scheduled + 24 * 60 * MINUTE, NOW).cancelled,
    false,
  );
  assert.equal(applyRealtime(updates.get('3'), REP, scheduled + MINUTE, NOW).cancelled, true);
  // No update, or one of another day: the timetable only.
  assert.deepEqual(applyRealtime(undefined, REP, scheduled, NOW), {
    at: scheduled,
    realtime: false,
    cancelled: false,
    passed: false,
  });
  assert.equal(
    applyRealtime(updates.get('1'), REP, scheduled + 24 * 60 * MINUTE, NOW).realtime,
    false,
  );
  assert.deepEqual(applyRealtime(updates.get('4'), ROYAL, scheduled, NOW), {
    at: scheduled + 30000,
    realtime: true,
    cancelled: false,
    passed: false,
  });
  // A platform missing from the update of the run (TAO drops the platforms
  // a vehicle has left), due within half an hour, is passed.
  const missing = index([{ tripId: '5', stops: [{ stopId: GAUL, time: at(-5) }] }]);
  assert.deepEqual(applyRealtime(missing.get('5'), ROYAL, scheduled, NOW), {
    at: scheduled,
    realtime: false,
    cancelled: false,
    passed: true,
  });
  // Due later, it keeps its timetable.
  assert.deepEqual(applyRealtime(missing.get('5'), ROYAL, scheduled + 20 * MINUTE, NOW), {
    at: scheduled + 20 * MINUTE,
    realtime: false,
    cancelled: false,
    passed: false,
  });
  // The run of another day (21 hours later) says nothing of it.
  assert.equal(
    applyRealtime(missing.get('5'), ROYAL, scheduled + 21 * 60 * MINUTE, NOW).passed,
    false,
  );
});

test('the real feed: times without delay, platforms already left gone', async () => {
  const updates = indexTripUpdates(decodeFeed(TRIP_UPDATES));
  assert.equal(updates.size, 91);
  // The 7 towards Herveline at the bay "Quai M bis" of the station: an
  // estimate, no delay (computed from the timetable of 12:20).
  const herveline = updates.get('ORLEANS:VehicleJourney:7_A_376_15_702_6_115900');
  assert.deepEqual(
    herveline.stops.find((stop) => stop.stopId === 'ORLEANS:StopArea:01017071'),
    { stopId: 'ORLEANS:StopArea:01017071', at: 1796469872000, delay: null, skipped: false },
  );
  // Gare d'Orléans: the 1, the 16 and the 17 of 12:12 have left (their bay
  // is gone from their update): no more announced, where the timetable
  // alone still shows them.
  const station = await fixturePassages("Gare d'Orléans");
  const timetable = await fixturePassages("Gare d'Orléans", { realtime: false });
  const trips = (list) => list.map((p) => p.trip.split('@')[0]);
  const gone = [
    'ORLEANS:VehicleJourney:16_R_262_15_1601_6_121200',
    'ORLEANS:VehicleJourney:17_R_100_15_1701_6_121200',
    'ORLEANS:VehicleJourney:1_R_560_15_111_6_114100',
  ];
  for (const trip of gone) {
    assert.ok(trips(timetable).includes(trip), trip);
    assert.ok(!trips(station).includes(trip), trip);
  }
  assert.equal(station.length, timetable.length - 3);
  assert.ok(timetable.every((p) => !p.realtime && p.delay === 0));
});

test('the passages of a real stop: timetable, real time, filters', async () => {
  const station = await fixturePassages("Gare d'Orléans");
  assert.equal(station.length, 52);
  assert.ok(station.every((p, i) => i === 0 || station[i - 1].at <= p.at));
  // The delay is the estimate minus the timetable: the 1 of 12:14 at 12:15:34.
  assert.deepEqual(
    station
      .slice(0, 3)
      .map((p) => [p.line, p.destination, p.realtime, p.delay, minutesLeft(p, NOW)]),
    [
      ['A', 'Jules Verne', true, 0, 3],
      ['1', 'Cap Saran', true, 2, 5],
      ['2', 'Gustave Eiffel', true, 1, 7],
    ],
  );
  // Every bay of the station: the tram and 14 bus lines.
  assert.equal(new Set(station.map((p) => p.line)).size, 15);
  assert.ok(station.every((p) => p.at > NOW - 30000 && p.at <= NOW + 24 * 60 * MINUTE));
  const routes = Map.groupBy(station, routeOf);
  assert.ok([...routes.values()].every((list) => list.length <= 8));
  // Filters: the tram A towards Jules Verne at République, the 7 both ways.
  const tramA = await fixturePassages('République', {
    lineId: 'ORLEANS:Line:A',
    direction: 'jules',
  });
  assert.deepEqual(
    tramA.map((p) => [p.trip.split('@')[0], p.realtime, p.cancelled]),
    [
      ['ORLEANS:VehicleJourney:A_A_467_15_A06_6_113450', true, false],
      ['ORLEANS:VehicleJourney:A_A_467_15_A07_6_114450', true, false],
      ['ORLEANS:VehicleJourney:A_A_467_15_A08_6_115450', true, false],
      ['ORLEANS:VehicleJourney:A_A_467_15_A01_6_120450', true, false],
      ['ORLEANS:VehicleJourney:A_A_467_15_A09_6_121445', true, false],
      ['ORLEANS:VehicleJourney:A_A_467_15_A10_6_122425', false, true],
    ],
  );
  const line7 = await fixturePassages("Gare d'Orléans", { lineId: 'ORLEANS:Line:7' });
  assert.deepEqual(
    line7.map((p) => [p.destination, p.realtime, p.delay]),
    [
      ['Herveline', true, 5],
      ['Quinze Pierres', true, 3],
      ['Herveline', true, 3],
      ['Quinze Pierres', true, 0],
    ],
  );
  assert.deepEqual(buildPassages({ timetable: null, stop: { ids: [] }, now: NOW }), []);
});

test('a line silent for three hours: its first departure of the next 24 hours', async () => {
  const reference = await readGtfs(GTFS_ZIP);
  const stop = groupStops(reference.stops, reference.linesByStop).find(
    (s) => s.name === 'République',
  );
  const { timetable } = await readGtfs(GTFS_ZIP, {
    stopIds: new Set(stop.ids),
    from: '20261204',
    to: '20261211',
  });
  // Saturday 20:00 (the fixture holds no evening): the first tram of Sunday.
  const list = buildPassages({ timetable, stop, now: paris('20:00') });
  assert.deepEqual(
    list.map((p) => [p.destination, p.trip, p.realtime, p.at]),
    [
      [
        'Jules Verne',
        'ORLEANS:VehicleJourney:A_A_473_16_A01_7_042440@20261206',
        false,
        paris('28:59:10'),
      ],
    ],
  );
});

test('a tram A with every platform skipped: a cancelled passage', async () => {
  // The run of 13:01 towards Jules Verne: every platform SKIPPED (their
  // times still sent), cancelled at République and De Gaulle alike.
  for (const name of ['République', 'De Gaulle']) {
    const list = await fixturePassages(name);
    const cancelled = cancelledPassages(list, NOW);
    assert.deepEqual(
      cancelled.map((p) => [p.trip, p.destination, p.realtime]),
      [['ORLEANS:VehicleJourney:A_A_467_15_A10_6_122425@20261205', 'Jules Verne', false]],
      name,
    );
    assert.equal(upcomingPassages(list, NOW).length, list.length - 1);
  }
  // The trams before it run.
  const republique = await fixturePassages('République');
  assert.deepEqual(
    republique.slice(0, 2).map((p) => [p.destination, p.cancelled, p.realtime]),
    [
      ['Hôpital de La Source', false, true],
      ['Jules Verne', false, true],
    ],
  );
});

test('an early vehicle gone from the platform is not announced', () => {
  const REP = 'ORLEANS:StopArea:TREPUB1';
  const timetable = {
    services: { W: ['20261205'] },
    trips: {
      t1: ['ORLEANS:Line:A', 'W', 'Jules Verne', 0],
      t2: ['ORLEANS:Line:A', 'W', 'Jules Verne', 0],
    },
    rows: [
      ['t1', REP, (12 * 60 + 12) * 60],
      ['t2', REP, (12 * 60 + 26) * 60],
    ],
  };
  const realtime = index([
    // t1 is ahead of its time: République is already left (a feed that
    // keeps the platform, its estimate in the past).
    { tripId: 't1', stops: [{ stopId: REP, time: NOW / 1000 - 60 }] },
    { tripId: 't2', stops: [{ stopId: REP, time: (NOW + 16 * MINUTE) / 1000 - 26 }] },
  ]);
  const list = buildPassages({ timetable, stop: { ids: [REP] }, realtime, now: NOW });
  assert.deepEqual(
    list.map((p) => [p.trip, p.realtime, p.delay]),
    [['t2@20261205', true, 0]],
  );
  // Without real time, the timetable.
  assert.equal(buildPassages({ timetable, stop: { ids: [REP] }, now: NOW }).length, 2);
});

test('a trip leaving from two platforms of one stop is listed once', () => {
  const Q = (id) => `ORLEANS:StopArea:${id}`;
  const timetable = {
    services: { W: ['20261205'] },
    trips: { t1: ['ORLEANS:Line:5', 'W', 'Les Auvernats', 0] },
    rows: [
      ['t1', Q('00017056'), (12 * 60 + 40) * 60],
      ['t1', Q('01017071'), (12 * 60 + 42) * 60],
    ],
  };
  const list = buildPassages({
    timetable,
    stop: { ids: [Q('00017056'), Q('01017071')] },
    now: NOW,
    lineName: (id) => id.split(':').pop(),
  });
  assert.deepEqual(
    list.map((p) => [p.line, p.platform]),
    [['5', Q('01017071')]],
  );
});

test('waits, the passages to come, the cancelled ones', () => {
  const list = [
    passage({ time: '12:09:50' }),
    passage({ time: '12:18', cancelled: true }),
    passage({ time: '12:22' }),
  ];
  assert.equal(minutesLeft(list[2], NOW), 11);
  assert.equal(minutesLeft(list[0], NOW), 0);
  assert.deepEqual(
    upcomingPassages(list, NOW).map((p) => p.trip),
    ['A-12:22'],
  );
  assert.deepEqual(
    cancelledPassages(list, NOW).map((p) => p.trip),
    ['A-12:18'],
  );
  assert.equal(routeOf(list[0]), 'ORLEANS:Line:A|jules verne');
  assert.equal(passage({ line: '5' }).lineId, 'ORLEANS:Line:5');
});
