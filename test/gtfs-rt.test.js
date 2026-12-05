import { test } from 'node:test';
import assert from 'node:assert/strict';

import { decodeFeed, readVarint } from '../src/gtfs-rt.js';
import { TRIP_UPDATES, NOW, encodeFeed, varint } from './helpers/fixtures.js';

test('varints, negative ones on 64 bits', () => {
  assert.deepEqual(readVarint(varint(300), 0), [300n, 2]);
  assert.equal(BigInt.asIntN(64, readVarint(varint(-44), 0)[0]), -44n);
  assert.throws(() => readVarint(Buffer.from([0x80]), 0), { kind: 'invalid' });
});

test('the real trip updates of TAO', () => {
  const feed = decodeFeed(TRIP_UPDATES);
  // The trip updates and the time of the fixture are one reading.
  assert.equal(feed.timestamp, NOW / 1000);
  assert.equal(feed.tripUpdates.length, 91);
  assert.deepEqual(feed.alerts, []);
  const [first] = feed.tripUpdates;
  // No start date: TAO sends the trips of the day only.
  assert.deepEqual(
    [first.tripId, first.routeId, first.directionId, first.startDate],
    ['ORLEANS:VehicleJourney:17_A_99_15_1702_6_121100', 'ORLEANS:Line:17', 0, ''],
  );
  // Times only, never a delay; no trip cancelled as a whole.
  const events = feed.tripUpdates.flatMap((update) =>
    update.stops.flatMap((stop) => [stop.arrival, stop.departure].filter(Boolean)),
  );
  assert.equal(events.length, 4960);
  assert.ok(events.every((event) => event.delay === null && Number.isFinite(event.time)));
  assert.ok(feed.tripUpdates.every((update) => !update.cancelled));
  // The platform already left is dropped: the trip starts at stop_sequence 2
  // (the GTFS counts from 0, the feed from 1).
  assert.deepEqual(
    first.stops.slice(0, 2).map((stop) => [stop.sequence, stop.stopId, stop.departure.time]),
    [
      [2, 'ORLEANS:StopArea:00049041', 1796469174],
      [3, 'ORLEANS:StopArea:01019506', 1796469209],
    ],
  );
  assert.equal(first.stops.length, 25);
  // A tram A with every platform skipped, its times still sent.
  const skipped = feed.tripUpdates.filter((update) => update.stops.some((stop) => stop.skipped));
  assert.deepEqual(
    skipped.map((update) => update.tripId),
    ['ORLEANS:VehicleJourney:A_A_467_15_A10_6_122425'],
  );
  assert.equal(skipped[0].stops.length, 27);
  assert.ok(skipped[0].stops.every((stop) => stop.skipped));
  assert.deepEqual(
    skipped[0].stops.find((stop) => stop.stopId === 'ORLEANS:StopArea:TREPUB1'),
    {
      sequence: 19,
      stopId: 'ORLEANS:StopArea:TREPUB1',
      arrival: { delay: null, time: 1796472073 },
      departure: { delay: null, time: 1796472111 },
      skipped: true,
      noData: false,
    },
  );
});

test('cancelled trips, skipped stops, effects; garbage refused', () => {
  const feed = decodeFeed(
    encodeFeed({
      tripUpdates: [
        { tripId: '1', routeId: 'ORLEANS:Line:A', cancelled: true },
        {
          tripId: '2',
          routeId: 'ORLEANS:Line:5',
          directionId: 1,
          startDate: '20261205',
          stops: [
            { stopId: 'ORLEANS:StopArea:TREPUB1', time: 1796469000, delay: -30 },
            { stopId: 'ORLEANS:StopArea:TREPUB2', skipped: true },
          ],
        },
      ],
      alerts: [
        {
          id: 'a',
          routeIds: ['ORLEANS:Line:B'],
          stopIds: ['ORLEANS:StopArea:TREPUB1'],
          effect: 1,
          url: 'https://x.fr',
        },
      ],
    }),
  );
  assert.equal(feed.tripUpdates[0].cancelled, true);
  const [arrival, skipped] = feed.tripUpdates[1].stops;
  assert.deepEqual(arrival.departure, { delay: -30, time: 1796469000 });
  assert.equal(feed.tripUpdates[1].startDate, '20261205');
  assert.equal(skipped.skipped, true);
  assert.equal(feed.tripUpdates[1].directionId, 1);
  assert.deepEqual(
    [feed.alerts[0].effect, feed.alerts[0].stopIds, feed.alerts[0].url],
    [1, ['ORLEANS:StopArea:TREPUB1'], 'https://x.fr'],
  );
  assert.throws(() => decodeFeed(Buffer.from('<html>Bad Gateway</html>')), { kind: 'invalid' });
  assert.throws(() => decodeFeed(Buffer.alloc(0)), { kind: 'invalid' });
});
