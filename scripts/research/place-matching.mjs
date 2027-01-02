/* global console, process */
// One-off research (#209): how often packages/core finds a saved place in the data of ADR-1208, with
// a rough position, with an exact one and with none. The lists are those of #208.
//
// Usage: node scripts/research/place-matching.mjs DATA_DIRECTORY REFERENCE.json [MODE]
//   PLACE_FILES=DIRECTORY in the environment measures the files of the app, apps/mobile/assets/places.
//   DATA_DIRECTORY  as for place-data-match.mjs, with states.ndjson
//   MODE            classes: right answers by likeness of the names, for setting the confidence, on
//                   every other place of the large list. results (default): what the app would say, on
//                   the 100 places and on the other half. wrong: each wrong answer of those.
//                   radius: within other distances of an exact position, on the half of "classes".
//                   words: how often the kind said by a name is that of the category.
//                   extract: packages/core/test/fixtures/places.json, on standard output.
//                   missing: answers with a hint when the place itself is taken out of the data.
import { createReadStream, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import {
  joinPlaceData,
  matchPlace,
  placeDataOf,
  readPlaceFile,
} from '../../packages/core/src/saved-places/index.ts';
import { kindsByName } from '../../packages/core/src/saved-places/kinds.ts';
import { wordsOf } from '../../packages/core/src/saved-places/names.ts';
import { distance } from '../../packages/core/src/distance.ts';
import { isOutdoors, kindsOfOsm, kindsOfOverture } from './place-data-kinds.mjs';
import { randomFrom } from './place-data-lib.mjs';

const [data, referenceFile, mode = 'results'] = process.argv.slice(2);
if (!referenceFile) {
  console.error(
    'usage: place-matching.mjs DATA_DIRECTORY REFERENCE.json [classes|radius|results|wrong|missing|words|extract]',
  );
  process.exit(2);
}
const json = (file) => JSON.parse(readFileSync(join(data, file), 'utf8'));
async function* lines(file) {
  for await (const line of createInterface({ input: createReadStream(join(data, file)) }))
    if (line) yield JSON.parse(line);
}

/** Each kind from one source, as ADR-1208 has it. */
async function* known() {
  for await (const p of lines('overture.ndjson')) {
    const kinds = kindsOfOverture(p);
    if (kinds.length && p.os !== 'permanently_closed' && !isOutdoors(kinds))
      yield { name: p.name, lat: p.lat, lon: p.lon, kinds };
  }
  for await (const p of lines('osm.ndjson')) {
    const kinds = kindsOfOsm(p.tags, p.name);
    if (isOutdoors(kinds)) yield { name: p.name, lat: p.lat, lon: p.lon, kinds };
  }
  for (const { tags, center } of json('routes.json').elements)
    if (center) yield { name: tags.name, lat: center.lat, lon: center.lon, kinds: ['hike'] };
}
const places = [];
for await (const place of known()) places.push(place);
const outlines = [];
for await (const { g } of lines('states.ndjson')) {
  const { type, coordinates } = typeof g === 'string' ? JSON.parse(g) : g;
  outlines.push(type === 'Polygon' ? [coordinates] : coordinates);
}
const placeData = process.env.PLACE_FILES
  ? joinPlaceData(
      ['businesses', 'outdoors'].map((name) =>
        readPlaceFile(readFileSync(join(process.env.PLACE_FILES, name + '.places'))),
      ),
    )
  : placeDataOf(places, outlines, 'research');
if (mode !== 'extract') console.log('places in the data', placeData.names);

const reference = JSON.parse(readFileSync(referenceFile, 'utf8'));
const trailheads = new Map(json('trailheads.json').map((t) => [t.trailhead, t]));
const test = reference.test.map((p) =>
  p.trailhead ? { ...p, ...trailheads.get(p.trailhead) } : p,
);
const large = json('large.json');
const half = (rest) => large.places.filter((_, i) => i % 2 === rest);

// hints are as far off as measured (place-id-position.mjs), in any direction
const errors = json('errors.json')
  .filter((error) => error < 100_000)
  .sort((a, b) => a - b);
const random = randomFrom(2090);
function moved({ lat, lon }, metres) {
  const direction = random() * 2 * Math.PI;
  const perDegree = 111_195;
  return {
    lat: lat + (metres * Math.cos(direction)) / perDegree,
    lon: lon + (metres * Math.sin(direction)) / (perDegree * Math.cos((lat * Math.PI) / 180)),
  };
}
const METHODS = {
  hint: (place) => {
    const { lat, lon } = moved(place, errors[Math.floor(random() * errors.length)]);
    return { name: place.name, hint: { nearLat: lat, nearLon: lon } };
  },
  position: ({ name, lat, lon }) => ({ name, position: { lat, lon } }),
  'position, 300 m off': (place) => ({ name: place.name, position: moved(place, 300) }),
  'name only': ({ name }) => ({ name }),
};

/** How far the matched place may be from the reference, whose point is often the middle of an area. */
const TOLERANCE_M = {
  trailhead: 1000,
  trail: 20_000,
  'state park': 5000,
  'natural area': 3000,
  'local park': 1000,
};
const EAT_OR_DRINK = ['restaurant', 'cafe', 'bar'];
/** `kinds` and `at` against the reference. */
function judge(place, kinds, at) {
  if (at && distance(at, place) > (TOLERANCE_M[place.group] ?? 500)) return 'wrong place';
  if (kinds.includes(place.kind)) return 'right';
  return EAT_OR_DRINK.includes(place.kind) && kinds.some((kind) => EAT_OR_DRINK.includes(kind))
    ? 'next kind'
    : 'wrong kind';
}

if (mode === 'classes') {
  for (const method of ['hint', 'position']) {
    const classes = new Map();
    for (const place of half(0)) {
      const { candidates } = matchPlace(METHODS[method](place), placeData);
      const [best] = candidates;
      if (!best) continue;
      const key = best.confidence.toFixed(2);
      const verdict = judge(place, best.place.kinds, best.place);
      const counts = classes.get(key) ?? {
        right: 0,
        'next kind': 0,
        'wrong place': 0,
        'wrong kind': 0,
      };
      counts[verdict] += 1;
      classes.set(key, counts);
    }
    for (const [key, c] of [...classes].sort(([a], [b]) => b.localeCompare(a))) {
      const all = Object.values(c).reduce((a, b) => a + b);
      const share = ((c.right + c['next kind']) / all).toFixed(2);
      console.log([method, key, all, share, ...Object.values(c)].join(' | '));
    }
  }
}

if (mode === 'results' || mode === 'wrong') {
  const COLUMNS = [
    'right',
    'next kind',
    'wrong place',
    'wrong kind',
    'suggested',
    'of these right',
    'none',
    'kind by name',
    'of these right ',
    'outside',
    'position unknown',
  ];
  if (mode === 'results') console.log(['list', 'method', 'places', ...COLUMNS].join(' | '));
  for (const [list, members] of [
    ['100 places', test],
    ['other half', half(1)],
  ])
    for (const [method, toMatch] of Object.entries(METHODS)) {
      const counts = Object.fromEntries(COLUMNS.map((column) => [column, 0]));
      for (const place of members) {
        const match = matchPlace(toMatch(place), placeData);
        if (match.result === 'matched') {
          const verdict = judge(place, match.kinds, match.position);
          counts[verdict] += 1;
          if (mode === 'wrong' && verdict.startsWith('wrong')) {
            const { place: found, confidence } = match.candidates[0];
            const metres = Math.round(distance(found, place));
            console.log(
              [
                list,
                method,
                verdict,
                place.group,
                place.name,
                found.name,
                found.kinds.join('+'),
                metres + ' m',
                confidence,
              ].join(' | '),
            );
          }
          continue;
        }
        counts[match.result] += 1;
        if (
          match.result === 'suggested' &&
          match.candidates.some((c) =>
            ['right', 'next kind'].includes(judge(place, c.place.kinds, c.place)),
          )
        )
          counts['of these right'] += 1;
        if (match.kindsFrom === 'name') {
          counts['kind by name'] += 1;
          if (['right', 'next kind'].includes(judge(place, match.kinds)))
            counts['of these right '] += 1;
        }
      }
      if (mode === 'results')
        console.log([list, method, members.length, ...Object.values(counts)].join(' | '));
    }
  if (mode === 'results') {
    const found = large.elsewhere.map((name) => matchPlace({ name }, placeData).candidates.length);
    console.log(
      'names of places elsewhere:',
      found.length,
      'found here',
      found.filter((n) => n).length,
      'once only',
      found.filter((n) => n === 1).length,
    );
  }
}

if (mode === 'missing')
  for (const [list, members] of [
    ['100 places', test],
    ['other half', half(1)],
  ]) {
    const counts = {};
    for (const place of members) {
      const gone = Math.max(1000, TOLERANCE_M[place.group] ?? 0);
      const without = {
        ...placeData,
        *near(at, metres, words) {
          for (const found of placeData.near(at, metres, words))
            if (distance(found, place) > gone) yield found;
        },
      };
      const { result } = matchPlace(METHODS.hint(place), without);
      counts[result] = (counts[result] ?? 0) + 1;
    }
    console.log(list, members.length, JSON.stringify(counts));
  }

if (mode === 'radius')
  for (const metres of [250, 500, 1000, 2000, 4000]) {
    const within = {
      ...placeData,
      near: (at, _, words) => placeData.near(at, metres, words),
    };
    const counts = { right: 0, 'next kind': 0, 'wrong place': 0, 'wrong kind': 0 };
    for (const place of half(0)) {
      const match = matchPlace(METHODS.position(place), within);
      const [best] = match.candidates;
      if (match.result === 'matched') counts[judge(place, match.kinds, best.place)] += 1;
    }
    console.log(metres, 'm', half(0).length, JSON.stringify(counts));
  }

if (mode === 'extract') {
  const around = [
    'Big Bay State Park',
    'Water Tower Park',
    'Seward Cafe',
    'St. James Hotel',
    'Showboat Saloon',
    'Beaver Island Trailhead',
  ];
  const found = new Map();
  for (const place of reference.test.filter(({ name }) => around.includes(name)))
    for (const near of [{ nearLat: place.lat, nearLon: place.lon }, undefined])
      for (const { place: known } of matchPlace({ name: place.name, hint: near }, placeData)
        .candidates)
        found.set(JSON.stringify(known), {
          ...known,
          lat: Number(known.lat.toFixed(5)),
          lon: Number(known.lon.toFixed(5)),
        });
  const words = {};
  for (const { name } of [...found.values(), ...around.map((name) => ({ name }))])
    for (const word of wordsOf(name)) words[word] = placeData.namesWith(word);
  console.log(
    JSON.stringify({ names: placeData.names, words, places: [...found.values()] }, null, 2),
  );
}

if (mode === 'words')
  for (const [file, kindsOf] of [
    ['overture.ndjson', (p) => kindsOfOverture({ ...p, name: '' })],
    ['osm.ndjson', (p) => kindsOfOsm(p.tags, '')],
  ]) {
    const counts = {};
    for await (const p of lines(file)) {
      const category = kindsOf(p);
      if (category.length === 0 || p.os === 'permanently_closed') continue;
      for (const kind of kindsByName(p.name)) {
        const count = (counts[kind] ??= { names: 0, right: 0 });
        count.names += 1;
        if (category.includes(kind)) count.right += 1;
      }
    }
    for (const [kind, { names, right }] of Object.entries(counts))
      console.log([file, kind, names, (right / names).toFixed(2)].join(' | '));
  }
