// The whole integration against the fake Gladys of the SDK
// (`@gladysassistant/integration-sdk/testing`), which checks the discovered
// devices, the states and the scene events like the host API does, and a
// fake TAO serving real (reduced) open data.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';

import { createApp, SCENE_ACTIONS, ACTIONS, IDLE_INTERVAL_MS } from '../src/app.js';
import { WIDGETS } from '../src/widgets.js';
import { TRIGGERS } from '../src/events.js';
import { formatTime } from '../src/time.js';
import {
  fakeTao,
  storePath,
  silent,
  encodeFeed,
  NOW,
  TZ,
  GTFS_URL,
  TRIP_UPDATES_URL,
  GTFS_LAST_MODIFIED,
} from './helpers/fixtures.js';

const CONFIG = {
  stop_1: "Gare d'Orléans",
  stop_1_line: 'tram A',
  stop_1_direction: 'Verne',
  stop_2: 'république',
  stop_3: 'Nulle part',
  // A field of an older form: TAO has no traffic, it is ignored.
  lines: 'A, B',
  interval: '60',
  language: 'fr',
};
const URLS = { gtfsUrl: GTFS_URL, tripUpdatesUrl: TRIP_UPDATES_URL };
const PREFIX = 'ext:test-integration';
const GARE_A = `${PREFIX}:stop:gare-d-orleans_a_verne`;
const REPUBLIQUE = `${PREFIX}:stop:republique`;
const MINUTE = 60 * 1000;
const TRIP_UPDATES = 'trip_updates';

/**
 * @description The integration, connected to a fake Gladys and a fake TAO.
 * @param {object} [options] - `{ config, path, logger }`.
 * @returns {Promise<object>} `{ gladys, app, api, clock, path }`.
 */
async function startApp({ config = CONFIG, path = storePath(), logger = silent } = {}) {
  const clock = { now: NOW };
  const api = fakeTao();
  const gladys = createFakeGladys({ config });
  const app = createApp(gladys, {
    fetch: api,
    ...URLS,
    storePath: path,
    now: () => clock.now,
    timeZone: TZ,
    timers: false,
    logger,
  });
  await gladys.connect();
  await app.whenReady();
  return { gladys, app, api, clock, path };
}

/**
 * @description A trip update written like TAO writes it: a time on its
 * platform, no delay nor start date.
 * @param {object} passage - The passage it updates.
 * @param {object} [fields] - `{ delay }` in minutes, or `{ cancelled }`.
 * @returns {object} For encodeFeed().
 */
const updateOf = (passage, { delay = 0, cancelled = false } = {}) => ({
  tripId: passage.trip.split('@')[0],
  routeId: passage.lineId,
  cancelled,
  stops: cancelled
    ? []
    : [
        {
          stopId: passage.platform,
          time: (passage.scheduled + delay * MINUTE) / 1000,
        },
      ],
});

const created = async (gladys, externalId) => {
  const device = gladys.fake.discoveredDevices.find((d) => d.external_id === externalId);
  assert.ok(device, `${externalId} is offered`);
  await gladys.fake.deviceCreated(device);
  return device;
};
const eventsOf = (gladys, key) => gladys.fake.sceneEvents.filter((event) => event.key === key);
const realtimeReads = (app) => app.api.requests.byEndpoint[TRIP_UPDATES] ?? 0;

test('two stops become two devices; unknown names are reported', async (t) => {
  const { gladys, api } = await startApp();
  t.after(() => gladys.fake.shutdown());
  assert.deepEqual(
    gladys.fake.discoveredDevices.map((device) => [device.external_id, device.name]),
    [
      [GARE_A, "TAO Gare d'Orléans (A → Verne)"],
      [REPUBLIQUE, 'TAO République'],
    ],
  );
  const status = gladys.fake.connectionStatus;
  assert.equal(status.connected, true);
  assert.equal(
    status.message.fr,
    'Connecté au réseau TAO : 2 arrêt(s), temps réel lu toutes les 60 s. Inconnu ou ambigu : Nulle part.',
  );
  // The timetable once, the real time of both stops in one request; no alert.
  assert.deepEqual(
    api.calls.map((call) => call.path),
    [GTFS_URL, TRIP_UPDATES_URL],
  );
  // The first readings are a baseline: nothing fires.
  assert.deepEqual(gladys.fake.sceneEvents, []);
});

test('created devices get their states, sent again after the creation', async (t) => {
  const { gladys, app, api, clock } = await startApp();
  t.after(() => gladys.fake.shutdown());
  await created(gladys, GARE_A);
  await created(gladys, REPUBLIQUE);
  const [next] = app.getSnapshot('gare-d-orleans_a_verne').passages;
  assert.deepEqual(
    [next.trip, next.destination, next.realtime],
    ['ORLEANS:VehicleJourney:A_A_467_15_A06_6_113450@20261205', 'Jules Verne', true],
  );
  assert.equal(gladys.fake.lastState(`${GARE_A}:wait`), Math.floor((next.at - NOW) / MINUTE));
  assert.equal(gladys.fake.lastState(`${GARE_A}:next`), 'A → Jules Verne · 3 min');
  assert.equal(gladys.fake.lastState(`${GARE_A}:delay`), 0);
  // République: a tram each way at the platform.
  assert.equal(
    gladys.fake.lastState(`${REPUBLIQUE}:next`),
    'A → Hôpital de La Source · À l’approche',
  );
  assert.equal(gladys.fake.lastState(`${REPUBLIQUE}:following`), 0);
  // The tram gets six minutes late (TAO sends the estimate only).
  api.state.tripUpdates = encodeFeed({
    timestamp: (NOW + MINUTE) / 1000,
    tripUpdates: [updateOf(next, { delay: 6 })],
  });
  clock.now += MINUTE;
  await app.readStops();
  assert.equal(gladys.fake.lastState(`${GARE_A}:delay`), 6);
  assert.match(gladys.fake.lastState(`${GARE_A}:next`), /\(\+6 min de retard\)$/);
});

test('departure soon: fired close to its mark, once, between two readings too', async (t) => {
  const { gladys, app, api, clock } = await startApp({
    config: {
      stop_1: 'République',
      stop_1_line: 'A',
      stop_1_direction: 'Jules Verne',
      language: 'en',
    },
  });
  t.after(() => gladys.fake.shutdown());
  // The tram A of 12:31.
  const passage = app
    .getSnapshot('republique_a_jules-verne')
    .passages.find((entry) => entry.scheduled > NOW + 20 * MINUTE);
  assert.equal(passage.trip, 'ORLEANS:VehicleJourney:A_A_467_15_A08_6_115450@20261205');
  clock.now += MINUTE;
  const at = clock.now + 12 * MINUTE;
  api.state.tripUpdates = encodeFeed({
    timestamp: clock.now / 1000,
    tripUpdates: [updateOf(passage, { delay: (at - passage.scheduled) / MINUTE })],
  });
  await app.readStops({ force: true });
  const ours = () =>
    eventsOf(gladys, TRIGGERS.DEPARTURE_SOON).filter(
      (event) => event.data.time === formatTime(at, TZ),
    );
  assert.deepEqual(ours(), []);
  // Seven minutes later, without a reading: the 5-minute mark (between readings).
  clock.now += 7 * MINUTE + 10000;
  await app.checkReminders();
  assert.deepEqual(
    ours().map((event) => [event.data.minutes, event.data.line, event.data.destination]),
    [['5', 'A', 'Jules Verne']],
  );
  assert.equal(ours()[0].data.stop, `${PREFIX}:stop:republique_a_jules-verne`);
  assert.match(
    ours()[0].data.summary,
    new RegExp(`^A towards Jules Verne leaves République in 5 min \\(${formatTime(at, TZ)}`),
  );
  await app.checkReminders();
  await app.readStops({ force: true });
  assert.equal(ours().length, 1);
});

test('departure cancelled: fired once per trip of the next hour, kept across a restart', async (t) => {
  const path = storePath();
  const config = { stop_1: 'République', stop_1_line: 'A', language: 'fr' };
  const { gladys, app, api, clock } = await startApp({ config, path });
  t.after(() => gladys.fake.shutdown());
  const passage = app
    .getSnapshot('republique_a')
    .passages.filter((entry) => entry.destination === 'Jules Verne')[1];
  assert.equal(formatTime(passage.scheduled, TZ), '12:21');
  api.state.tripUpdates = encodeFeed({ tripUpdates: [updateOf(passage, { cancelled: true })] });
  await app.readStops({ force: true });
  await app.readStops({ force: true });
  const cancelled = eventsOf(gladys, TRIGGERS.DEPARTURE_CANCELLED);
  assert.deepEqual(
    cancelled.map((event) => [event.data.line, event.data.time, event.data.stop]),
    [['A', '12:21', `${PREFIX}:stop:republique_a`]],
  );
  assert.equal(
    cancelled[0].data.summary,
    'Le A de 12:21 vers Jules Verne à République est supprimé.',
  );
  // Shown in the widget after the next tram, left out of the waits.
  const widget = await gladys.fake.widgetGet(WIDGETS.DEPARTURES, { settings: {}, language: 'fr' });
  assert.deepEqual(
    widget.data.content.components[2].items
      .filter((item) => item.label === 'A → Jules Verne')
      .map((item) => [item.value, item.color]),
    [['À l’approche · supprimé 12:21', 'warning']],
  );
  // A restart on the same /data: nothing replayed, nothing downloaded again.
  const second = createFakeGladys({ config });
  t.after(() => second.fake.shutdown());
  const calls = api.calls.length;
  clock.now += MINUTE;
  const restarted = createApp(second, {
    fetch: api,
    ...URLS,
    storePath: path,
    now: () => clock.now,
    timeZone: TZ,
    timers: false,
    logger: silent,
  });
  await second.connect();
  await restarted.whenReady();
  await restarted.readStops({ force: true });
  assert.deepEqual(eventsOf(second, TRIGGERS.DEPARTURE_CANCELLED), []);
  assert.deepEqual(
    api.calls.slice(calls).map((call) => call.path),
    [TRIP_UPDATES_URL, TRIP_UPDATES_URL],
  );
});

test('the real skipped tram A: a cancelled passage, a baseline', async (t) => {
  const { gladys, app } = await startApp({
    config: { stop_1: 'République', stop_1_direction: 'Jules Verne', language: 'fr' },
  });
  t.after(() => gladys.fake.shutdown());
  const stop = `${PREFIX}:stop:republique_jules-verne`;
  await created(gladys, stop);
  assert.deepEqual(
    app
      .getSnapshot('republique_jules-verne')
      .passages.map((p) => [formatTime(p.scheduled, TZ), p.cancelled]),
    [
      ['12:11', false],
      ['12:21', false],
      ['12:31', false],
      ['12:41', false],
      ['12:51', false],
      ['13:01', true],
    ],
  );
  // Left out of the waits: the next tram is at the platform.
  assert.equal(gladys.fake.lastState(`${stop}:next`), 'A → Jules Verne · À l’approche');
  // Already cancelled at the first reading: no event.
  await app.readStops({ force: true });
  assert.deepEqual(eventsOf(gladys, TRIGGERS.DEPARTURE_CANCELLED), []);
  const widget = await gladys.fake.widgetGet(WIDGETS.DEPARTURES, { settings: {}, language: 'fr' });
  assert.deepEqual(
    widget.data.content.components[2].items.map((item) => [item.label, item.value]),
    [['A → Jules Verne', 'À l’approche · supprimé 13:01']],
  );
});

test('without an estimate: the timetable, said so, no delay published', async (t) => {
  const { gladys, app, api } = await startApp({
    config: {
      stop_1: "Gare d'Orléans",
      stop_1_line: 'A',
      stop_1_direction: 'Jules Verne',
      language: 'fr',
    },
  });
  t.after(() => gladys.fake.shutdown());
  const stop = `${PREFIX}:stop:gare-d-orleans_a_jules-verne`;
  await created(gladys, stop);
  const delays = () =>
    gladys.fake.states.filter((state) => state.device_feature_external_id === `${stop}:delay`)
      .length;
  const published = delays();
  assert.equal(published, 1);
  api.state.tripUpdates = encodeFeed({ tripUpdates: [] });
  await app.readStops({ force: true });
  assert.equal(gladys.fake.lastState(`${stop}:next`), 'A → Jules Verne · 3 min (théorique)');
  assert.equal(delays(), published);
});

test('one request for every stop; quiet stops every 10 minutes', async (t) => {
  const { gladys, app, clock } = await startApp({
    config: {
      stop_1: 'République',
      stop_2: "Gare d'Orléans",
      stop_2_line: '5',
      interval: '30',
      added_stops: [
        { stop: 'de-gaulle', line: '', direction: '' },
        { stop: 'gare-d-orleans', line: 'ORLEANS:Line:20', direction: '' },
      ],
    },
  });
  t.after(() => gladys.fake.shutdown());
  assert.equal(app.getStops().length, 4);
  // The stored route id "ORLEANS:Line:20" is the line 20.
  assert.equal(app.getStops()[3].name, "Gare d'Orléans (20)");
  const before = realtimeReads(app);
  clock.now += 31 * 1000;
  await app.readStops();
  assert.equal(realtimeReads(app), before + 1, 'four devices, one request');
  // The 16 leaves the station at 12:47 only: read every 10 minutes.
  const quietStop = await startApp({ config: { stop_1: "Gare d'Orléans", stop_1_line: '16' } });
  t.after(() => quietStop.gladys.fake.shutdown());
  const quiet = realtimeReads(quietStop.app);
  quietStop.clock.now += 2 * MINUTE;
  await quietStop.app.readStops();
  assert.equal(realtimeReads(quietStop.app), quiet);
  quietStop.clock.now += IDLE_INTERVAL_MS;
  await quietStop.app.readStops();
  assert.equal(realtimeReads(quietStop.app), quiet + 1);
});

test('the open data down: a clear status; without real time, the timetable', async (t) => {
  const { gladys, app, api, clock } = await startApp();
  t.after(() => gladys.fake.shutdown());
  await created(gladys, GARE_A);
  api.state.fail = 503;
  clock.now += 2 * MINUTE;
  await app.readStops();
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.match(gladys.fake.connectionStatus.message.en, /do not answer \(trip_updates: HTTP 503\)/);
  // The timetable kept in /data still gives the departures.
  assert.match(gladys.fake.lastState(`${GARE_A}:next`), /\(théorique\)$/);
  api.state.fail = null;
  clock.now += 2 * MINUTE;
  await app.readStops();
  assert.equal(gladys.fake.connectionStatus.connected, true);
  assert.doesNotMatch(gladys.fake.lastState(`${GARE_A}:next`), /théorique/);
  // The real time alone failing (the timetable is kept): the status says it,
  // the timetable meanwhile.
  api.state.failRealtime = 502;
  clock.now += 2 * MINUTE;
  await app.readStops();
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.match(gladys.fake.lastState(`${GARE_A}:next`), /\(théorique\)$/);
});

test('widgets: followed stops, a typed stop; valid in every language', async (t) => {
  const { gladys } = await startApp();
  t.after(() => gladys.fake.shutdown());
  for (const language of ['en', 'fr', 'de', 'es']) {
    const answers = [
      await gladys.fake.widgetGet(WIDGETS.DEPARTURES, { settings: {}, language }),
      await gladys.fake.widgetGet(WIDGETS.DEPARTURES, {
        settings: { stops: [GARE_A, REPUBLIQUE] },
        language,
      }),
      await gladys.fake.widgetGet(WIDGETS.DEPARTURES, {
        settings: { stop_name: 'De Gaulle', line: 'B' },
        language,
      }),
    ];
    for (const answer of answers) {
      assert.equal(answer.success, true);
      assert.deepEqual(validateWidgetContent(answer.data.content), [], language);
    }
  }
  const typed = await gladys.fake.widgetGet(WIDGETS.DEPARTURES, {
    settings: { stop_name: 'De Gaulle', line: 'B' },
    language: 'fr',
  });
  const [heading, , status] = typed.data.content.components;
  assert.equal(heading.text, 'De Gaulle (B)');
  assert.deepEqual(
    status.items.map((item) => [item.label, item.value]),
    [
      ['B → Georges Pompidou', 'À l’approche · 9 min'],
      ['B → Clos du Hameau', '10 min · 21 min'],
    ],
  );
  const unknown = await gladys.fake.widgetGet(WIDGETS.DEPARTURES, {
    settings: { stop_name: 'République', line: 'Z9' },
    language: 'en',
  });
  assert.equal(unknown.data.content.components[0].text, 'Unknown or ambiguous: Z9.');
});

test('scene action: the next departures of a stop', async (t) => {
  const { gladys } = await startApp();
  t.after(() => gladys.fake.shutdown());
  const next = await gladys.fake.sceneAction(SCENE_ACTIONS.GET_NEXT_DEPARTURES, {
    stop: REPUBLIQUE,
  });
  assert.equal(next.success, true);
  const { outputs } = next.data;
  assert.deepEqual(
    [outputs.found, outputs.line, outputs.destination, outputs.minutes, outputs.realtime],
    [true, 'A', 'Hôpital de La Source', 0, true],
  );
  assert.equal(outputs.delay_minutes, 0);
  // The tram the other way follows within the minute.
  assert.equal(
    outputs.summary,
    'Prochain passage à République : A vers Hôpital de La Source à l’approche. Le suivant à l’approche.',
  );
  // No device given: the first stop.
  const first = await gladys.fake.sceneAction(SCENE_ACTIONS.GET_NEXT_DEPARTURES, {});
  assert.equal(first.data.outputs.stop_name, "Gare d'Orléans (A → Verne)");
  assert.deepEqual(Object.values(SCENE_ACTIONS), ['get_next_departures']);
});

test('configuration actions: test, find a stop, diagnostic', async (t) => {
  const { gladys, api } = await startApp();
  t.after(() => gladys.fake.shutdown());
  const tested = await gladys.fake.action(ACTIONS.TEST_CONNECTION);
  assert.equal(tested.success, true);
  const fr = tested.data.message.fr;
  assert.match(fr, /^Open data TAO joint : 16 lignes, 381 arrêts/);
  assert.match(fr, /Gare d'Orléans \(A → Verne\) : \d+ passage\(s\), prochain A dans 3 min/);
  assert.match(fr, /République : 12 passage\(s\), prochain A à l’approche/);
  assert.match(fr, /inconnu ou ambigu : Nulle part$/);
  // The timetable asked again with If-Modified-Since: a 304.
  const gtfs = api.calls.filter((call) => call.path === GTFS_URL);
  assert.equal(gtfs.length, 2);
  assert.equal(gtfs[1].headers['if-modified-since'], GTFS_LAST_MODIFIED);
  const found = await gladys.fake.action(ACTIONS.SEARCH_STOP, { query: 'gaulle' });
  const text = found.data.message.fr;
  assert.match(text, /^Saisissez le nom/);
  // The short ids of the platforms, the lines in the order of the network.
  assert.match(text, /\n• De Gaulle \[01001506, TGAULA1, TGAULA2, TGAULB1, TGAULB2\] → A, B, 20$/);
  const short = await gladys.fake.action(ACTIONS.SEARCH_STOP, { query: 'r' });
  assert.match(short.data.message.en, /at least two letters/);
  const none = await gladys.fake.action(ACTIONS.SEARCH_STOP, { query: 'zzz' });
  assert.equal(none.data.message.en, 'No stop matches "zzz".');
  const diagnostic = await gladys.fake.action(ACTIONS.DIAGNOSTIC);
  assert.match(diagnostic.data.message.en, /TAO diagnostic/);
});

test('test the connection: the open data unreachable', async (t) => {
  const { gladys, api } = await startApp();
  t.after(() => gladys.fake.shutdown());
  api.state.fail = 'network';
  const tested = await gladys.fake.action(ACTIONS.TEST_CONNECTION);
  // The timetable kept answers for the lines and stops; the real time says
  // the failure.
  assert.match(tested.data.message.fr, /^Open data TAO joint : 16 lignes, 381 arrêts · /);
  assert.match(
    tested.data.message.fr,
    / · Open data TAO : l’open data du réseau TAO ne répond pas · /,
  );
  assert.match(tested.data.message.en, /TAO open data: the open data of TAO do not answer/);
});

test('add, list and remove stops with the buttons, beyond the three of the form', async (t) => {
  const { gladys, app } = await startApp();
  t.after(() => gladys.fake.shutdown());
  const added = await gladys.fake.action(ACTIONS.ADD_STOP, {
    stop: 'de gaulle',
    line: 'ligne 20',
  });
  assert.match(added.data.message.en, /^Stop added: De Gaulle \(20\)\. 3 stop\(s\)/);
  // Stored as resolved: the stop code and the route id of the 20.
  assert.deepEqual(gladys.fake.config.added_stops, [
    { stop: 'de-gaulle', line: 'ORLEANS:Line:20', direction: '' },
  ]);
  assert.ok(
    gladys.fake.discoveredDevices.some(
      (device) => device.external_id === `${PREFIX}:stop:de-gaulle_20`,
    ),
  );
  const snapshot = app.getSnapshot('de-gaulle_20');
  assert.ok(snapshot.passages.length > 0);
  assert.ok(snapshot.passages.every((p) => p.lineId === 'ORLEANS:Line:20' && p.line === '20'));
  const again = await gladys.fake.action(ACTIONS.ADD_STOP, { stop: 'De Gaulle', line: '20' });
  assert.match(again.data.message.en, /already followed/);
  const unknown = await gladys.fake.action(ACTIONS.ADD_STOP, { stop: 'Nowhere' });
  assert.equal(unknown.data.message.en, 'Unknown or ambiguous: Nowhere.');
  const list = await gladys.fake.action(ACTIONS.LIST_STOPS);
  assert.equal(
    list.data.message.fr,
    '4 arrêt(s) suivi(s) :\n' +
      "1. Gare d'Orléans (A → Verne) (formulaire, arrêt 1)\n" +
      '2. République (formulaire, arrêt 2)\n' +
      '3. Nulle part (formulaire, arrêt 3, inconnu ou ambigu)\n' +
      '4. De Gaulle (20)',
  );
  const inForm = await gladys.fake.action(ACTIONS.REMOVE_STOP, { stop: '2' });
  assert.match(inForm.data.message.en, /is stop 2 of the form/);
  const removed = await gladys.fake.action(ACTIONS.REMOVE_STOP, { stop: '4' });
  assert.match(removed.data.message.en, /^Stop removed: De Gaulle \(20\)/);
  assert.deepEqual(gladys.fake.config.added_stops, []);
  assert.equal(app.getStops().length, 2);
});
