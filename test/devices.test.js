// The traps of the Gladys core that the fake Gladys does not catch
// (community feedback, thread 11005): a device is only polled with
// should_poll AND poll_frequency, every feature needs min / max / read_only /
// has_feedback, a wrong category / type pair shows no icon nor label, and a
// single invalid field rejects the whole discovery batch.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';

import {
  stopKey,
  followedName,
  idsOf,
  parseExternalId,
  buildStopDevice,
  buildStopStates,
  DEVICE_TYPES,
} from '../src/device.js';
import { LANGUAGES } from '../src/i18n.js';
import { fakeGladys, NOW, TZ, passage } from './helpers/fixtures.js';

const REPUBLIQUE_A = {
  stop: { code: 'republique', name: 'République' },
  line: { id: 'ORLEANS:Line:A', name: 'A', mode: 'tram' },
  direction: 'Jules Verne',
};
REPUBLIQUE_A.key = stopKey(REPUBLIQUE_A.stop, REPUBLIQUE_A.line, REPUBLIQUE_A.direction);
REPUBLIQUE_A.name = followedName(REPUBLIQUE_A);
const GARE = {
  stop: { code: 'gare-d-orleans', name: "Gare d'Orléans" },
  line: null,
  direction: '',
};
GARE.key = stopKey(GARE.stop, null, '');
GARE.name = followedName(GARE);
// The line 20 is the route "ORLEANS:Line:20": the device uses its name.
const DE_GAULLE_20 = {
  stop: { code: 'de-gaulle', name: 'De Gaulle' },
  line: { id: 'ORLEANS:Line:20', name: '20', mode: 'bus' },
  direction: '',
};
DE_GAULLE_20.key = stopKey(DE_GAULLE_20.stop, DE_GAULLE_20.line, '');
DE_GAULLE_20.name = followedName(DE_GAULLE_20);
const PASSAGES = [
  passage({ time: '12:23', delay: 1 }),
  passage({ time: '12:38', delay: 0 }),
  passage({ time: '12:19', line: '20', destination: "Pont de l'Europe" }),
];
const forStop = (list) =>
  list.filter((entry) => entry.lineId === 'ORLEANS:Line:A').sort((a, b) => a.at - b.at);

const devices = (language) => [
  buildStopDevice(fakeGladys, REPUBLIQUE_A, language),
  buildStopDevice(fakeGladys, GARE, language),
  buildStopDevice(fakeGladys, DE_GAULLE_20, language),
];

// Pairs with an icon and a label in the Gladys front (front/src/utils/consts.js).
const PAIRS = [
  [DEVICE_FEATURE_CATEGORIES.TEXT, DEVICE_FEATURE_TYPES.TEXT.TEXT, undefined],
  [
    DEVICE_FEATURE_CATEGORIES.DURATION,
    DEVICE_FEATURE_TYPES.DURATION.INTEGER,
    DEVICE_FEATURE_UNITS.MINUTES,
  ],
];
test('devices are never polled by Gladys: the integration has its own timer', () => {
  for (const device of devices('en')) {
    assert.equal(device.should_poll, false, device.external_id);
    assert.equal(device.poll_frequency, undefined);
  }
});

test('every feature carries min, max, read_only and has_feedback, in every language', () => {
  for (const language of LANGUAGES) {
    for (const device of devices(language)) {
      for (const feature of device.features) {
        for (const key of ['min', 'max']) {
          assert.equal(typeof feature[key], 'number', `${feature.external_id}.${key}`);
        }
        assert.ok(feature.min <= feature.max, feature.external_id);
        assert.equal(feature.read_only, true, feature.external_id);
        assert.equal(feature.has_feedback, false, feature.external_id);
        assert.ok(feature.name.length > 0 && feature.name.length <= 255);
      }
      const names = new Set(device.features.map((feature) => feature.name));
      assert.equal(names.size, device.features.length, 'every feature has its own name');
    }
  }
});

test('category / type / unit pairs known to the Gladys front, from the SDK constants', () => {
  for (const feature of devices('en').flatMap((device) => device.features)) {
    assert.ok(
      PAIRS.some(
        ([category, type, unit]) =>
          feature.category === category && feature.type === type && feature.unit === unit,
      ),
      `${feature.external_id}: ${feature.category}/${feature.type}/${feature.unit}`,
    );
  }
});

test('ids from the code of the stop, the line name and the direction; read back', () => {
  const [republique, gare, deGaulle] = devices('fr');
  assert.equal(republique.external_id, 'ext:tao-orleans:stop:republique_a_jules-verne');
  assert.equal(republique.name, 'TAO République (A → Jules Verne)');
  assert.equal(republique.model, 'TAO');
  assert.equal(gare.external_id, 'ext:tao-orleans:stop:gare-d-orleans');
  assert.equal(gare.name, "TAO Gare d'Orléans");
  // The line name ("20"), never the route id ("ORLEANS:Line:20").
  assert.deepEqual(
    [deGaulle.external_id, deGaulle.name],
    ['ext:tao-orleans:stop:de-gaulle_20', 'TAO De Gaulle (20)'],
  );
  assert.deepEqual(parseExternalId('ext:tao-orleans:stop:gare-d-orleans:wait'), {
    type: 'stop',
    key: 'gare-d-orleans',
  });
  assert.deepEqual(parseExternalId('ext:tao-orleans:stop:de-gaulle_20'), {
    type: 'stop',
    key: 'de-gaulle_20',
  });
  // No line device: a line id is not ours.
  assert.equal(parseExternalId('ext:tao-orleans:line:a'), null);
  assert.equal(parseExternalId('something'), null);
  // Other accents or case in the direction: the same device.
  assert.equal(stopKey(REPUBLIQUE_A.stop, REPUBLIQUE_A.line, 'JULES VERNE'), REPUBLIQUE_A.key);
  assert.deepEqual(
    republique.params.map((param) => [param.name, param.value]),
    [
      ['TAO_STOP', 'République'],
      ['TAO_LINE', 'A'],
      ['TAO_DIRECTION', 'Jules Verne'],
    ],
  );
  assert.deepEqual(
    gare.params.map((param) => param.name),
    ['TAO_STOP'],
  );
});

test('stop states: the next passage, the two waits and the delay', () => {
  const states = buildStopStates(fakeGladys, REPUBLIQUE_A, forStop(PASSAGES), {
    language: 'fr',
    now: NOW,
    timeZone: TZ,
  });
  const byKey = Object.fromEntries(
    states.map((s) => [s.device_feature_external_id.split(':').pop(), s.state ?? s.text]),
  );
  // 12:10:26: the A of 12:23, 1 min late (12:24), then the one of 12:38.
  assert.equal(byKey.wait, 13);
  assert.equal(byKey.following, 27);
  assert.equal(byKey.delay, 1);
  assert.equal(byKey.next, 'A → Jules Verne · 13 min (+1 min de retard)');
  // An early one counts 0.
  const early = buildStopStates(
    fakeGladys,
    REPUBLIQUE_A,
    [passage({ time: '12:33', delay: -10 })],
    {
      language: 'fr',
      now: NOW,
      timeZone: TZ,
    },
  );
  assert.equal(early.find((s) => s.device_feature_external_id.endsWith(':delay')).state, 0);
  // The timetable only: no delay published, the text says it.
  const scheduled = buildStopStates(
    fakeGladys,
    REPUBLIQUE_A,
    [passage({ time: '12:16', realtime: false })],
    { language: 'en', now: NOW, timeZone: TZ },
  );
  assert.deepEqual(
    scheduled.map((s) => s.device_feature_external_id.split(':').pop()),
    ['next', 'wait'],
  );
  assert.equal(scheduled[0].text, 'A → Jules Verne · 5 min (timetable)');
  // At 12:10, the first trip of the next service day (04:59 on the 6th) is
  // tomorrow on the clock.
  const morning = buildStopStates(
    fakeGladys,
    REPUBLIQUE_A,
    [passage({ time: '28:59', realtime: false })],
    { language: 'fr', now: NOW, timeZone: TZ },
  );
  assert.equal(morning[0].text, 'A → Jules Verne · demain 04:59 (théorique)');
  // Nothing announced: the waits are left untouched.
  const empty = buildStopStates(fakeGladys, GARE, [], { language: 'es', now: NOW });
  assert.deepEqual(
    empty.map((s) => s.text),
    ['Ningún paso anunciado'],
  );
});

test('the discovery batch and the states pass the checks of the fake host API', async (t) => {
  const gladys = createFakeGladys({});
  t.after(() => gladys.fake.shutdown());
  await gladys.connect();
  for (const language of LANGUAGES) {
    await gladys.publishDiscoveredDevices([
      buildStopDevice(gladys, REPUBLIQUE_A, language),
      buildStopDevice(gladys, DE_GAULLE_20, language),
    ]);
  }
  const [stop, other] = gladys.fake.discoveredDevices;
  await gladys.fake.deviceCreated(stop);
  await gladys.fake.deviceCreated(other);
  await gladys.publishStates(
    buildStopStates(gladys, REPUBLIQUE_A, forStop(PASSAGES), { language: 'en', now: NOW }),
  );
  assert.equal(idsOf(gladys, DEVICE_TYPES.STOP, REPUBLIQUE_A.key).device, stop.external_id);
  assert.equal(idsOf(gladys, DEVICE_TYPES.STOP, DE_GAULLE_20.key).device, other.external_id);
  assert.equal(gladys.fake.lastState(`${stop.external_id}:wait`), 13);
});
