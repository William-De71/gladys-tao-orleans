import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  zipEntries,
  readEntry,
  splitCsvLine,
  eachRow,
  gtfsSeconds,
  serviceDates,
  readGtfs,
  baseName,
} from '../src/gtfs.js';
import { GTFS_ZIP, makeZip, gtfsFiles } from './helpers/fixtures.js';

test('a zip, deflated or stored, read through its central directory', async () => {
  for (const store of [false, true]) {
    const zip = makeZip({ 'a.txt': 'héllo', 'dir/b.txt': 'b' }, { store });
    const entries = zipEntries(zip);
    assert.deepEqual([...entries.keys()], ['a.txt', 'b.txt']);
    assert.equal((await readEntry(zip, entries, 'a.txt')).toString('utf8'), 'héllo');
    assert.equal(await readEntry(zip, entries, 'none.txt'), null);
  }
  assert.throws(() => zipEntries(Buffer.from('not a zip at all, not at all')), {
    kind: 'invalid',
  });
});

test('CSV: quotes, CRLF, a byte order mark', () => {
  assert.deepEqual(splitCsvLine('a,"b, c",d'), ['a', 'b, c', 'd']);
  assert.deepEqual(splitCsvLine('"say ""hi""",x'), ['say "hi"', 'x']);
  const rows = [];
  eachRow(Buffer.from('﻿id,name\r\n1,"Gare, Orléans"\r\n\r\n2,République\r\n'), (row, column) =>
    rows.push([row[column('id')], row[column('name')]]),
  );
  assert.deepEqual(rows, [
    ['1', 'Gare, Orléans'],
    ['2', 'République'],
  ]);
  eachRow(null, () => assert.fail('no row'));
});

test('GTFS times beyond midnight; the dates of the services', () => {
  assert.equal(gtfsSeconds('06:43:00'), 6 * 3600 + 43 * 60);
  assert.equal(gtfsSeconds('25:10:30'), 25 * 3600 + 10 * 60 + 30);
  assert.equal(gtfsSeconds('soon'), null);
  const calendar = Buffer.from(
    'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n' +
      'WEEK,1,1,1,1,1,0,0,20261001,20261231\n',
  );
  const dates = Buffer.from(
    'service_id,date,exception_type\nWEEK,20261028,2\nSUN,20261101,1\nOLD,20250101,1\n',
  );
  assert.deepEqual(Object.fromEntries(serviceDates(calendar, dates, '20261026', '20261102')), {
    WEEK: ['20261026', '20261027', '20261029', '20261030', '20261102'],
    SUN: ['20261101'],
  });
});

test('the bay of a hub is not part of the name of its stop', () => {
  assert.equal(baseName("Gare d'Orléans - Quai J"), "Gare d'Orléans");
  assert.equal(baseName("Gare d'Orléans - Quai M bis"), "Gare d'Orléans");
  // The bay "N bis" of the station of Orléans, named alone.
  assert.equal(baseName('QUAI N BIS'), "Gare d'Orléans");
  // The short spelling of the bays of Chèques Postaux.
  assert.equal(baseName('Chèques Postaux - M. Ricoud - Quai A'), 'Chèques Postaux - Michel Ricoud');
  assert.equal(baseName('Chèques Postaux - Michel Ricoud'), 'Chèques Postaux - Michel Ricoud');
  // A dash that is not a bay stays.
  assert.equal(baseName('Larry - Saint Fiacre'), 'Larry - Saint Fiacre');
  assert.equal(baseName("Bel Air - L'O"), "Bel Air - L'O");
  assert.equal(baseName('République'), 'République');
});

test('the GTFS of TAO: reference data, then the departures of some platforms', async () => {
  const reference = await readGtfs(GTFS_ZIP);
  // The routes in the order of the file, without route_sort_order; the
  // route ids are not the names; the trams A and B are route_type 0.
  assert.deepEqual(
    reference.routes.map((route) => [route.id, route.shortName, route.type, route.sortOrder]),
    [
      ['ORLEANS:Line:11', '11', 3, null],
      ['ORLEANS:Line:16', '16', 3, null],
      ['ORLEANS:Line:17', '17', 3, null],
      ['ORLEANS:Line:1', '1', 3, null],
      ['ORLEANS:Line:20', '20', 3, null],
      ['ORLEANS:Line:25', '25', 3, null],
      ['ORLEANS:Line:2', '2', 3, null],
      ['ORLEANS:Line:3', '3', 3, null],
      ['ORLEANS:Line:4', '4', 3, null],
      ['ORLEANS:Line:5', '5', 3, null],
      ['ORLEANS:Line:6', '6', 3, null],
      ['ORLEANS:Line:7', '7', 3, null],
      ['ORLEANS:Line:A', 'A', 0, null],
      ['ORLEANS:Line:B', 'B', 0, null],
      ['ORLEANS:Line:40', '40', 3, null],
      ['ORLEANS:Line:45', '45', 3, null],
    ],
  );
  assert.equal(reference.stops.length, 800);
  assert.equal(reference.timetable, null);
  // The bays of the station keep the name of their stop, without the bay.
  const station = reference.stops.filter((stop) => stop.name === "Gare d'Orléans");
  assert.equal(station.length, 14);
  assert.ok(station.some((stop) => stop.id === 'ORLEANS:StopArea:01001704'));
  assert.ok(!reference.stops.some((stop) => / - quai /i.test(stop.name)));
  // République: the tram A only; a bay of the station: its buses.
  const lines = (id) => reference.linesByStop[`ORLEANS:StopArea:${id}`];
  assert.deepEqual(lines('TREPUB1'), ['ORLEANS:Line:A']);
  assert.deepEqual(lines('00017056'), ['ORLEANS:Line:5', 'ORLEANS:Line:25', 'ORLEANS:Line:4']);
  assert.deepEqual(lines('TGAULB1'), ['ORLEANS:Line:B']);
  const ids = ['ORLEANS:StopArea:TREPUB1', 'ORLEANS:StopArea:TREPUB2'];
  const { timetable } = await readGtfs(GTFS_ZIP, {
    stopIds: new Set(ids),
    from: '20261205',
    to: '20261206',
  });
  assert.equal(timetable.rows.length, 17);
  assert.deepEqual(
    ids.map((id) => timetable.rows.filter((row) => row[1] === id).length),
    [9, 8],
  );
  // No calendar.txt: the dates come from calendar_dates.txt alone. Saturday
  // noon, then the Sunday morning.
  assert.deepEqual(timetable.services, {
    'ORLEANS:TimeTable:15_6:LOC': ['20261205'],
    'ORLEANS:TimeTable:16_7:LOC': ['20261206'],
  });
  // No trip_headsign: the destination is the last stop.
  assert.deepEqual(timetable.trips['ORLEANS:VehicleJourney:A_A_467_15_A01_6_120450'], [
    'ORLEANS:Line:A',
    'ORLEANS:TimeTable:15_6:LOC',
    'Jules Verne',
    0,
  ]);
  for (const [tripId, stopId, seconds] of timetable.rows) {
    assert.ok(ids.includes(stopId));
    assert.ok(seconds >= 4.9 * 3600 && seconds <= 13.1 * 3600, `${tripId} ${seconds}`);
    const trip = timetable.trips[tripId];
    assert.ok(timetable.services[trip[1]].length > 0, tripId);
  }
  // A terminus is an arrival, never a departure: the last stop of a trip
  // (its highest stop_sequence).
  const files = gtfsFiles();
  const rows = files['stop_times.txt']
    .trim()
    .split('\n')
    .slice(1)
    .map((line) => line.split(','));
  const tripId = rows.at(-1)[0];
  const last = rows
    .filter((row) => row[0] === tripId)
    .sort((a, b) => Number(b[4]) - Number(a[4]))[0];
  const { timetable: end } = await readGtfs(GTFS_ZIP, {
    stopIds: new Set([last[3]]),
    from: '20261204',
    to: '20261211',
  });
  assert.ok(!end.rows.some(([id]) => id === last[0]));
});

test('on demand (pickup_type 2): never a departure', async () => {
  // TAO sends no call on demand today: a tram A at République turned into
  // one by hand.
  const files = gtfsFiles();
  const trip = 'ORLEANS:VehicleJourney:A_A_467_15_A01_6_120450';
  const onDemand = files['stop_times.txt'].replace(
    /^(ORLEANS:VehicleJourney:A_A_467_15_A01_6_120450,12:41:05,12:41:25,ORLEANS:StopArea:TREPUB1,18,)0,/m,
    '$12,',
  );
  assert.notEqual(onDemand, files['stop_times.txt']);
  const stopIds = new Set(['ORLEANS:StopArea:TREPUB1', 'ORLEANS:StopArea:TREPUB2']);
  const range = { stopIds, from: '20261205', to: '20261205' };
  const { timetable: regular } = await readGtfs(GTFS_ZIP, range);
  const { timetable } = await readGtfs(makeZip({ ...files, 'stop_times.txt': onDemand }), range);
  assert.ok(regular.rows.some(([tripId]) => tripId === trip));
  assert.ok(!timetable.rows.some(([tripId]) => tripId === trip));
  assert.equal(timetable.rows.length, regular.rows.length - 1);
});

test('headsigns: "Direction_X" loses its prefix, "Aller" / "Retour" take the last stop', async () => {
  const files = {
    'routes.txt': 'route_id,route_short_name,route_type\nR,9,3\n',
    'stops.txt': 'stop_id,stop_name,stop_lat,stop_lon\nS1,Un,45.77,3.08\nS2,Deux,45.78,3.08\n',
    'trips.txt':
      'route_id,service_id,trip_id,trip_headsign\nR,W,t1,Direction_Deux\nR,W,t2,Aller\nR,W,t3,\n',
    'calendar.txt':
      'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n' +
      'W,1,1,1,1,1,1,1,20261201,20261231\n',
    'stop_times.txt':
      'trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type\n' +
      't1,08:00:00,08:00:00,S1,1,0\nt1,08:05:00,08:05:00,S2,2,0\n' +
      't2,09:00:00,09:00:00,S1,1,\nt2,09:05:00,09:05:00,S2,2,\n' +
      't3,10:00:00,10:00:00,S1,1,2\nt3,10:05:00,10:05:00,S2,2,2\n',
  };
  const zip = makeZip(files);
  const reference = await readGtfs(zip);
  assert.deepEqual(reference.linesByStop, { S1: ['R'], S2: ['R'] });
  const { timetable } = await readGtfs(zip, {
    stopIds: new Set(['S1']),
    from: '20261203',
    to: '20261203',
  });
  assert.deepEqual(
    timetable.rows.map(([tripId]) => [tripId, timetable.trips[tripId][2]]),
    [
      ['t1', 'Deux'],
      ['t2', 'Deux'],
    ],
  );
  // A line on demand everywhere is no line.
  const onDemand = await readGtfs(
    makeZip({
      ...files,
      'stop_times.txt': files['stop_times.txt'].replace(/,0\n/g, ',2\n').replace(/,\n/g, ',2\n'),
    }),
  );
  assert.deepEqual(onDemand.routes, []);
});

test('a GTFS without its files is refused', async () => {
  await assert.rejects(readGtfs(makeZip({ 'agency.txt': 'agency_id\n1\n' })), {
    kind: 'invalid',
  });
});
