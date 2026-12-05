// Builds the widget contents of the illustrations with the integration's own
// code: node gen.mjs <repo> <out.json> (run by render.sh)
//
// The departures widget at Gare d'Orléans, on a real Saturday noon in
// Orléans: the open data of TAO read on 2026-12-05 at 12:10 (Paris) and kept
// in test/fixtures (the GTFS of the trips of that hour, the trip updates of
// that minute) go through the real code (src/gtfs.js, src/departures.js) and
// the real widget builder (src/widgets.js): tram A and the buses of the bays
// "Quai C" to "Quai N" in real time. Nothing is added: the cancelled tram A
// towards Jules Verne is a real one (every platform of that trip came
// SKIPPED in the feed).
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const [repo, out] = process.argv.slice(2);
const load = (path) => import(pathToFileURL(`${repo}/${path}`).href);
const { buildDeparturesWidget } = await load('src/widgets.js');
const { LANGUAGES } = await load('src/i18n.js');
const { NOW, TZ, fixturePassages } = await load('test/helpers/fixtures.js');
const manifest = JSON.parse(readFileSync(`${repo}/gladys-assistant-integration.json`, 'utf8'));

// The vehicles at the platform at that very minute are left out, so the
// picture shows waits rather than "approaching".
const passages = (await fixturePassages("Gare d'Orléans")).filter((p) => p.at >= NOW + 90 * 1000);

const contents = {};
for (const language of LANGUAGES) {
  contents[language] = {
    departures: buildDeparturesWidget({
      title: "Gare d'Orléans",
      passages,
      readAt: NOW,
      count: 8,
      language,
      now: NOW,
      timeZone: TZ,
    }),
  };
}
const widgets = Object.fromEntries(
  manifest.widgets.map((w) => [w.key, { icon: w.icon, label: w.label }]),
);
writeFileSync(out, JSON.stringify({ now: NOW, widgets, contents }));
