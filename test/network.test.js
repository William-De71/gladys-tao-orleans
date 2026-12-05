import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

import {
  fold,
  slug,
  lineOf,
  byLine,
  groupStops,
  findLine,
  findStop,
  shortId,
  searchStops,
  gtfsDate,
  createNetwork,
  MODES,
} from '../src/network.js';
import { readGtfs } from '../src/gtfs.js';
import { createTaoClient } from '../src/tao-api.js';
import { createStore } from '../src/store.js';
import { newDaySince } from '../src/time.js';
import {
  GTFS_ZIP,
  NOW,
  TZ,
  fakeTao,
  makeZip,
  gtfsFiles,
  GTFS_URL,
  TRIP_UPDATES_URL,
  storePath,
  silent,
  GTFS_LAST_MODIFIED,
} from './helpers/fixtures.js';
import { fingerprint } from '../src/tao-api.js';

const reference = await readGtfs(GTFS_ZIP);
const lines = reference.routes.map(lineOf).sort(byLine);
const stops = groupStops(reference.stops, reference.linesByStop);

test('names folded for comparisons, slugs for the ids', () => {
  assert.equal(fold("Gare d'Orléans"), 'gare d orleans');
  assert.equal(fold('Hôpital de La Source'), 'hopital de la source');
  assert.equal(slug('Chèques Postaux - Michel Ricoud'), 'cheques-postaux-michel-ricoud');
  assert.equal(gtfsDate(NOW, TZ), '20261205');
  // The short form of a GTFS id, the part worth reading.
  assert.equal(shortId('ORLEANS:StopArea:TREPUB1'), 'TREPUB1');
  assert.equal(shortId('TREPUB1'), 'TREPUB1');
  assert.equal(shortId(''), '');
});

test('lines: route id, public name, mode and colour, in the order of TAO', () => {
  // The route ids are not the names.
  assert.deepEqual(
    lines.find((line) => line.name === '5'),
    {
      id: 'ORLEANS:Line:5',
      name: '5',
      longName: 'PISCINE DE SARAN - LES AUVERNATS',
      mode: MODES.BUS,
      color: '#38B6AB',
      order: null,
    },
  );
  // No route_sort_order: the trams A and B first, then the buses by number.
  assert.deepEqual(
    lines.map((line) => [line.name, line.mode]),
    [
      ['A', 'tram'],
      ['B', 'tram'],
      ['1', 'bus'],
      ['2', 'bus'],
      ['3', 'bus'],
      ['4', 'bus'],
      ['5', 'bus'],
      ['6', 'bus'],
      ['7', 'bus'],
      ['11', 'bus'],
      ['16', 'bus'],
      ['17', 'bus'],
      ['20', 'bus'],
      ['25', 'bus'],
      ['40', 'bus'],
      ['45', 'bus'],
    ],
  );
  // The numbered lines by number, then the others by name (the night line
  // N); any other route type is a bus.
  const plan = [
    { id: 'ORLEANS:Line:N', shortName: 'N', type: 3 },
    { id: 'ORLEANS:Line:66', shortName: '66', type: 3 },
    { id: 'ORLEANS:Line:7', shortName: '7', type: 3 },
    { id: 'ORLEANS:Line:B', shortName: 'B', type: 0 },
    { id: 'ORLEANS:Line:A', shortName: 'A', type: 0 },
    { id: 'X', shortName: 'X', type: 6 },
  ]
    .map(lineOf)
    .sort(byLine);
  assert.deepEqual(
    plan.map((line) => line.name),
    ['A', 'B', '7', '66', 'N', 'X'],
  );
  assert.equal(plan.find((line) => line.id === 'X').mode, MODES.BUS);
  // A network that sends its order keeps it.
  const ordered = [
    { id: '2', shortName: '2', type: 3, sortOrder: 1 },
    { id: 'T', shortName: 'T', type: 0, sortOrder: 2 },
  ]
    .map(lineOf)
    .sort(byLine);
  assert.deepEqual(
    ordered.map((line) => line.id),
    ['2', 'T'],
  );
});

test('a line is typed the way users read it: its name first, its route id last', () => {
  const id = (typed) => findLine(lines, typed)?.id ?? null;
  assert.equal(id('A'), 'ORLEANS:Line:A');
  assert.equal(id('a'), 'ORLEANS:Line:A');
  assert.equal(id('tram a'), 'ORLEANS:Line:A');
  assert.equal(id('Tramway B'), 'ORLEANS:Line:B');
  assert.equal(id('ligne 5'), 'ORLEANS:Line:5');
  assert.equal(id('bus 25'), 'ORLEANS:Line:25');
  assert.equal(id('05'), 'ORLEANS:Line:5');
  // The route ids, as the added stops store them.
  assert.equal(id('ORLEANS:Line:40'), 'ORLEANS:Line:40');
  assert.equal(id('orleans:line:a'), 'ORLEANS:Line:A');
  // Not in the fixture, or not a line: unknown.
  assert.equal(id('N'), null);
  assert.equal(id('21'), null);
  assert.equal(id('tram'), null);
  assert.equal(id(''), null);
});

test('stops: the platforms of one name in one place, their codes and lines', () => {
  assert.equal(stops.length, 381);
  // République: the two platforms of the tram A, shown by their short ids.
  assert.deepEqual(
    stops.find((stop) => stop.name === 'République'),
    {
      code: 'republique',
      name: 'République',
      ids: ['ORLEANS:StopArea:TREPUB1', 'ORLEANS:StopArea:TREPUB2'],
      platforms: ['TREPUB1', 'TREPUB2'],
      lines: ['ORLEANS:Line:A'],
      lat: 47.90432,
      lon: 1.90439,
    },
  );
  // Gare d'Orléans: the tram A and every bay of the buses ("Quai C" to
  // "Quai N", "QUAI N BIS") make one stop.
  const station = stops.find((stop) => stop.name === "Gare d'Orléans");
  assert.equal(station.code, 'gare-d-orleans');
  assert.equal(station.ids.length, 14);
  assert.ok(station.platforms.includes('TGARDO1'));
  assert.ok(station.platforms.includes('01001704'));
  assert.equal(station.lines.length, 15);
  assert.ok(station.lines.includes('ORLEANS:Line:A'));
  assert.ok(!stops.some((stop) => / - quai |^quai n bis$/i.test(stop.name)));
  // De Gaulle: the two trams and the bus 20.
  assert.deepEqual(stops.find((stop) => stop.name === 'De Gaulle').lines, [
    'ORLEANS:Line:20',
    'ORLEANS:Line:A',
    'ORLEANS:Line:B',
  ]);
  // Every code is unique; no homonym today.
  assert.equal(new Set(stops.map((stop) => stop.code)).size, stops.length);
  // A name in two places makes two stops, "-2" for the place of the
  // greater smallest platform id.
  const homonyms = groupStops(
    [
      { id: 'GARA', code: '', name: 'Gare', lat: 47.9, lon: 1.9 },
      { id: 'GARR', code: '', name: 'Gare', lat: 47.9005, lon: 1.9005 },
      { id: 'GAGEA', code: '', name: 'Gare', lat: 47.95, lon: 1.95 },
      { id: 'LB1', code: '', name: 'Larry Saint Fiacre', lat: 0, lon: 0 },
      { id: 'LB2', code: '', name: 'Larry - Saint Fiacre', lat: 0, lon: 0 },
    ],
    {},
  );
  assert.deepEqual(
    homonyms.map((stop) => [stop.code, stop.ids]),
    [
      ['gare', ['GAGEA']],
      ['gare-2', ['GARA', 'GARR']],
      ['larry-saint-fiacre', ['LB1', 'LB2']],
    ],
  );
});

test('a stop is typed by its name, a few of its words or a platform id', () => {
  const name = (typed) => findStop(stops, typed)?.name ?? null;
  assert.equal(name('république'), 'République');
  assert.equal(name('REPUBLIQUE'), 'République');
  assert.equal(name("gare d'orleans"), "Gare d'Orléans");
  assert.equal(name('gare-d-orleans'), "Gare d'Orléans");
  assert.equal(name('de gaulle'), 'De Gaulle');
  assert.equal(name('cheques ricoud'), 'Chèques Postaux - Michel Ricoud');
  // A platform id, short or as the GTFS writes it.
  assert.equal(name('TREPUB1'), 'République');
  assert.equal(name('trepub2'), 'République');
  assert.equal(name('ORLEANS:StopArea:TREPUB1'), 'République');
  assert.equal(name('01001704'), "Gare d'Orléans");
  // "République", "Place de la République": the user says which.
  assert.equal(name('repub'), null);
  assert.equal(name('hopital'), null);
  assert.equal(name('Nulle part'), null);
  assert.equal(name(''), null);
  assert.deepEqual(
    searchStops(stops, 'gare').map((stop) => stop.name),
    ["Gare d'Orléans", 'Gare des Aubrais', 'Champs Gareaux'],
  );
  assert.deepEqual(searchStops(stops, '  '), []);
});

/**
 * @description A network on the fake TAO, with its store.
 * @param {object} [options] - `{ path, clock }`.
 * @returns {Promise<object>} `{ network, api, fetch, store, clock, path }`.
 */
async function network({ path = storePath(), clock = { now: NOW } } = {}) {
  const fetch = fakeTao();
  const api = createTaoClient({
    fetch,
    now: () => clock.now,
    gtfsUrl: GTFS_URL,
    tripUpdatesUrl: TRIP_UPDATES_URL,
  });
  const store = createStore({ path });
  await store.load();
  return {
    network: createNetwork({
      api,
      store,
      zipPath: join(dirname(path), 'tao-orleans-gtfs.zip'),
      now: () => clock.now,
      isNewDay: (since) => newDaySince(since, clock.now, TZ),
      timeZone: TZ,
      logger: silent,
    }),
    api,
    fetch,
    store,
    clock,
    path,
  };
}

test('the timetable is read once, kept with the zip, asked again with If-Modified-Since', async () => {
  const first = await network();
  assert.equal((await first.network.lines()).length, 16);
  assert.equal((await first.network.stops()).length, 381);
  await first.network.resolveStop('république');
  assert.equal(first.fetch.calls.length, 1);
  assert.equal(first.store.data.network.version, GTFS_LAST_MODIFIED);
  assert.ok(existsSync(join(dirname(first.path), 'tao-orleans-gtfs.zip')));
  // A restart: the store and the zip, nothing downloaded.
  const restart = await network({ path: first.path });
  assert.equal((await restart.network.resolveLine('5')).id, 'ORLEANS:Line:5');
  assert.equal(restart.fetch.calls.length, 0);
  // The next day (after 04:00): asked again, a 304, nothing read.
  restart.clock.now = NOW + 24 * 3600 * 1000;
  await restart.network.lines();
  assert.deepEqual(
    restart.fetch.calls.map((call) => [call.path, call.headers['if-modified-since']]),
    [[GTFS_URL, GTFS_LAST_MODIFIED]],
  );
  assert.equal(restart.api.requests.notModified, 1);
  // A new timetable is read: a line less.
  const files = gtfsFiles();
  restart.fetch.state.zip = makeZip({
    ...files,
    'routes.txt': files['routes.txt']
      .split('\n')
      .filter((line) => !line.startsWith('ORLEANS:Line:45,'))
      .join('\n'),
  });
  restart.fetch.state.lastModified = 'Sat, 05 Dec 2026 18:30:00 GMT';
  assert.equal((await restart.network.lines(true)).length, 15);
  assert.equal(restart.store.data.network.version, 'Sat, 05 Dec 2026 18:30:00 GMT');
  // A failure keeps what is known.
  restart.fetch.state.fail = 503;
  assert.equal((await restart.network.lines(true)).length, 15);
});

test('a server without Last-Modified: the zip compared by its SHA-1', async () => {
  const { network: net, fetch, store } = await network();
  fetch.state.lastModified = '';
  await net.lines();
  assert.equal(store.data.network.version, fingerprint(GTFS_ZIP));
});

test('without anything kept, a failure is an error', async () => {
  const { network: net, fetch } = await network();
  fetch.state.fail = 'network';
  await assert.rejects(net.lines(), { kind: 'unreachable' });
});

test('the timetable of the stops: built from the zip, kept while it holds them', async () => {
  const { network: net } = await network();
  const republique = await net.resolveStop('république');
  const station = await net.resolveStop("gare d'orleans");
  const first = await net.timetable([republique]);
  assert.deepEqual(first.codes, ['republique']);
  // From yesterday (by the calendar) to six days ahead.
  assert.equal(first.from, '20261204');
  assert.equal(first.to, '20261211');
  assert.ok(first.rows.length > 10);
  assert.ok(first.rows.every(([, stopId]) => republique.ids.includes(stopId)));
  // Kept as is for the same stop.
  assert.equal(await net.timetable([republique]), first);
  // Another stop: both.
  const both = await net.timetable([station]);
  assert.deepEqual(both.codes, ['republique', 'gare-d-orleans']);
  assert.equal(net.describeTimetable().stops.length, 2);
  assert.deepEqual(net.linesOfPlatform('ORLEANS:StopArea:TREPUB1'), ['ORLEANS:Line:A']);
  assert.equal(net.peekLine('ORLEANS:Line:5').name, '5');
  assert.equal(net.peekLine('ORLEANS:Line:A').mode, 'tram');
  assert.equal(net.peekLine('ORLEANS:Line:B').mode, 'tram');
  assert.equal(net.peekLine('ORLEANS:Line:20').mode, 'bus');
});
