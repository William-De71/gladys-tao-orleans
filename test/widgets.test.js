// The widget contents pass the validator of the SDK (what the core would
// drop or truncate), in every language.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';

import {
  buildDeparturesWidget,
  messageContent,
  readCount,
  routeValue,
  BOARD_COUNT,
  WIDGETS,
} from '../src/widgets.js';
import { LANGUAGES } from '../src/i18n.js';
import { NOW, TZ, passage, fixturePassages } from './helpers/fixtures.js';

const REPUBLIQUE = await fixturePassages('République');
const GARE = await fixturePassages("Gare d'Orléans");
const DE_GAULLE = await fixturePassages('De Gaulle');

/**
 * @description Assert that the core would keep the content whole.
 * @param {object} content - The content.
 * @param {string} label - For the message.
 */
function assertValid(content, label) {
  assert.deepEqual(validateWidgetContent(content), [], label);
}

test('one widget only: the departures (TAO publishes no traffic)', () => {
  assert.deepEqual(WIDGETS, { DEPARTURES: 'departures' });
});

test('departures widget: one compact row per route, soonest first, in every language', () => {
  for (const language of LANGUAGES) {
    const content = buildDeparturesWidget({
      title: "Gare d'Orléans",
      passages: GARE,
      readAt: NOW,
      count: 6,
      language,
      now: NOW,
      timeZone: TZ,
    });
    assertValid(content, language);
    const [heading, caption, status] = content.components;
    assert.equal(heading.text, "Gare d'Orléans");
    assert.match(caption.text, /^TAO · .*12:10/);
    assert.equal(status.items.length, 6);
  }
  // The station: the tram A and the buses of every bay; the skipped tram A
  // of 13:03 shown after the next two.
  const station = buildDeparturesWidget({
    title: "Gare d'Orléans",
    passages: GARE,
    readAt: NOW,
    count: 6,
    language: 'fr',
    now: NOW,
    timeZone: TZ,
  });
  assert.deepEqual(
    station.components[2].items.map((item) => [item.label, item.value, item.color]),
    [
      ['A → Jules Verne', '3 min · 13 min · supprimé 13:03', 'warning'],
      ['1 → Cap Saran', '5 min · 18 min', 'success'],
      ['2 → Gustave Eiffel', '7 min · 25 min', 'success'],
      ['6 → Piscine de Saran', '8 min · 36 min', 'success'],
      ['2 → Belles rives', '8 min · 28 min', 'success'],
      ['A → Hôpital de La Source', '8 min · 18 min', 'success'],
    ],
  );
  // République: two trams at the platform now; the row towards Jules
  // Verne too long, the trip after next goes first, the cancellation stays.
  const republique = buildDeparturesWidget({
    title: 'République',
    passages: REPUBLIQUE,
    readAt: NOW,
    count: 6,
    language: 'fr',
    now: NOW,
    timeZone: TZ,
  });
  assert.deepEqual(
    republique.components[2].items.map((item) => [item.label, item.value, item.color]),
    [
      ['A → Hôpital de La Source', 'À l’approche · 10 min', 'success'],
      ['A → Jules Verne', 'À l’approche · supprimé 13:01', 'warning'],
    ],
  );
});

test('departures widget: a cancelled trip and a late one colour their row', () => {
  const passages = [
    passage({ time: '12:15', cancelled: true, trip: 'C1' }),
    passage({ time: '12:23', trip: 'C2' }),
    passage({ time: '12:13', line: 'B', destination: 'Clos du Hameau', delay: 6 }),
    passage({ time: '12:17', line: '5', destination: 'Les Auvernats' }),
  ].sort((a, b) => a.at - b.at);
  const content = buildDeparturesWidget({
    title: 'République',
    passages,
    readAt: NOW,
    count: 6,
    language: 'fr',
    now: NOW,
    timeZone: TZ,
  });
  assertValid(content, 'troubled');
  assert.deepEqual(
    content.components[2].items.map((item) => [item.label, item.value, item.color]),
    [
      ['5 → Les Auvernats', '6 min', 'success'],
      ['B → Clos du Hameau', '8 min', 'warning'],
      ['A → Jules Verne', 'supprimé 12:15 · 12 min', 'warning'],
    ],
  );
});

test('departures widget: the two next trips, the cancellations of the hour, the colour of what is shown', () => {
  const rows = (passages) =>
    buildDeparturesWidget({
      title: 'République',
      passages: passages.sort((a, b) => a.at - b.at),
      readAt: NOW,
      count: 6,
      language: 'fr',
      now: NOW,
      timeZone: TZ,
    }).components[2].items.map((item) => [item.label, item.value, item.color]);
  // A short destination: room for two trips and a cancellation.
  const short = (fields) => passage({ destination: 'Ambert', ...fields });
  // A cancellation after the two next trips is shown: it explains the orange.
  assert.deepEqual(
    rows([
      short({ time: '12:17' }),
      short({ time: '12:27' }),
      short({ time: '12:37', cancelled: true }),
    ]),
    [['A → Ambert', '6 min · 16 min · supprimé 12:37', 'warning']],
  );
  // A cancellation between two trips does not hide the second one.
  assert.deepEqual(
    rows([
      short({ time: '12:17' }),
      short({ time: '12:27', cancelled: true }),
      short({ time: '12:37' }),
    ]),
    [['A → Ambert', '6 min · supprimé 12:27 · 26 min', 'warning']],
  );
  // Beyond the hour, the same service day: still two trips.
  assert.deepEqual(rows([short({ time: '13:30' }), short({ time: '13:39' })]), [
    ['A → Ambert', '13:30 · 13:39', 'success'],
  ]);
  // Too long for one line: the trip after the next goes first, then the
  // latest cancellations; the next trip that runs always stays.
  const far = (fields) => passage({ destination: 'Hôpital de La Source', ...fields });
  assert.deepEqual(
    rows([
      far({ time: '12:14', cancelled: true }),
      far({ time: '12:15', cancelled: true }),
      far({ time: '12:18' }),
      far({ time: '12:32' }),
    ]),
    [['A → Hôpital de La Source', 'supprimé 12:14 · 7 min', 'warning']],
  );
  // A row cut down to its next trip is no longer orange for what it hides.
  const longest = (fields) =>
    passage({
      destination: 'Saint-Jean-de-la-Ruelle Mairie / Saint-Jean-de-Braye Bionne / Chécy',
      ...fields,
    });
  assert.deepEqual(
    rows([longest({ time: '12:15', cancelled: true }), longest({ time: '12:18' })]).map(
      ([, value, color]) => [value, color],
    ),
    [['7 min', 'success']],
  );
});

test('departures widget: times beyond an hour, the next days, nothing announced', () => {
  const options = { language: 'en', now: NOW, timeZone: TZ };
  const late = [passage({ time: '12:17' }), passage({ time: '12:43', realtime: false })];
  assert.equal(routeValue(late, options), '6 min · 32 min');
  // Later today on the clock stays a plain time.
  assert.equal(routeValue([passage({ time: '13:39' })], options), '13:39');
  const timetable = (time) => passage({ time, realtime: false });
  assert.equal(routeValue([timetable('23:50')], options), '23:50');
  const sunday = buildDeparturesWidget({
    title: 'Jules Verne',
    passages: [timetable('28:59'), timetable('29:20')],
    readAt: NOW,
    count: 6,
    language: 'fr',
    now: NOW,
    timeZone: TZ,
  });
  assertValid(sunday, 'tomorrow');
  assert.equal(sunday.components[2].items[0].value, 'demain 04:59');
  assert.equal(routeValue([timetable('53:10')], options), 'Mon 05:10');
  const empty = buildDeparturesWidget({
    title: 'Jules Verne',
    passages: [],
    readAt: NOW,
    count: 6,
    language: 'de',
    now: NOW,
    timeZone: TZ,
  });
  assertValid(empty, 'empty');
  assert.equal(empty.components[1].text, 'Keine Abfahrt angekündigt. TAO · aktualisiert um 12:10.');
  assert.equal(empty.ttl_seconds, 300);
});

test('departures widget: several stops in one list, a row per stop then its routes', () => {
  const content = buildDeparturesWidget({
    boards: [
      { title: 'République', label: 'République', passages: REPUBLIQUE, readAt: NOW },
      {
        title: 'De Gaulle',
        label: 'De Gaulle',
        passages: DE_GAULLE,
        readAt: NOW - 60000,
      },
      { title: 'Jules Verne', label: 'Jules Verne', passages: [], readAt: NOW },
    ],
    count: 6,
    language: 'fr',
    now: NOW,
    timeZone: TZ,
  });
  assertValid(content, 'several');
  const [heading, caption, status] = content.components;
  assert.equal(heading.text, 'République · De Gaulle · Jules Verne');
  assert.equal(caption.text, 'TAO');
  assert.equal(status.items[0].icon, 'map-pin');
  assert.equal(status.items[0].value, 'lu à 12:10');
  // The tram B two minutes late at De Gaulle, a few seconds away: "À
  // l’approche".
  assert.deepEqual(
    status.items.map((item) => [item.label, item.value]),
    [
      ['République', 'lu à 12:10'],
      ['A → Hôpital de La Source', 'À l’approche · 10 min'],
      ['A → Jules Verne', 'À l’approche · supprimé 13:01'],
      ['De Gaulle', 'lu à 12:09'],
      ['B → Georges Pompidou', 'À l’approche · 9 min'],
      ['A → Hôpital de La Source', '3 min · 13 min'],
      ['Jules Verne', 'Aucun passage annoncé'],
    ],
  );
  assert.ok(status.items.length <= 10);
});

test('messages and settings', () => {
  assertValid(messageContent('Hello'), 'message');
  assert.equal(readCount(undefined, BOARD_COUNT), BOARD_COUNT.default);
  assert.equal(readCount('99', BOARD_COUNT), BOARD_COUNT.max);
  assert.equal(readCount(0, BOARD_COUNT), BOARD_COUNT.min);
});
