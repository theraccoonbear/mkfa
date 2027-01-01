/* global console, process */
// One-off research (#208): how often a place is found in open data by its name and a rough position,
// or by its name alone within a state.
//
// Usage: node scripts/research/place-data-match.mjs DATA_DIRECTORY REFERENCE.json LIST [MODE]
//   DATA_DIRECTORY  overture.ndjson, osm.ndjson (place-data-extract.sql), routes.json (Overpass),
//                   errors.json (place-id-position.mjs), trailheads.json (place-data-trailheads.mjs)
//                   and large.json (place-data-reference.mjs)
//   LIST            tune, test or large
//   MODE            summary (default), places (each place), thresholds, groups or missing (what is
//                   found when the place itself is taken out of the data), short (names of places
//                   to hike without the words that say so)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { createReadStream } from 'node:fs';
import { isOutdoors, kindsOfName, kindsOfOsm, kindsOfOverture } from './place-data-kinds.mjs';
import { distance, randomFrom, words } from './place-data-lib.mjs';

const [data, referenceFile, listName, mode = 'summary'] = process.argv.slice(2);
if (!listName) {
  console.error('usage: place-data-match.mjs DATA_DIRECTORY REFERENCE.json tune|test|large [MODE]');
  process.exit(2);
}

/** Radius of the search round the rough position. */
const RADIUS_M = 12_000;
/** Candidates this much worse than the best are not looked at. */
const MARGIN = 0.05;
/** Candidates nearer to each other than this are one place. */
const SAME_PLACE_M = 1000;
const THRESHOLD = 0.75;
/** Share of the candidates that must agree on a kind when they are not one place. */
const MOST = 0.75;
/** How far a found position may be from the reference, whose point is often the middle of an area. */
const TOLERANCE_M = {
  trailhead: 1000,
  trail: 20_000,
  'state park': 5000,
  'natural area': 3000,
  'local park': 1000,
};
const toleranceOf = (place) => TOLERANCE_M[place.group] ?? 500;

async function* lines(file) {
  for await (const line of createInterface({ input: createReadStream(join(data, file)) }))
    if (line) yield JSON.parse(line);
}

const overture = [];
for await (const p of lines('overture.ndjson')) {
  const kinds = kindsOfOverture(p);
  if (!kinds.length || p.os === 'permanently_closed') continue;
  overture.push({ name: p.name, st: p.st, lat: p.lat, lon: p.lon, kinds, what: p.tp, ds: p.ds });
}
const osm = [];
for await (const p of lines('osm.ndjson')) {
  const kinds = kindsOfOsm(p.tags, p.name);
  if (!kinds.length) continue;
  const what = Object.entries(p.tags)
    .filter(([, value]) => value)
    .map(([key, value]) => key + '=' + value)
    .join(' ');
  osm.push({ name: p.name, st: p.st, lat: p.lat, lon: p.lon, kinds, what });
}
for (const { tags, center } of JSON.parse(readFileSync(join(data, 'routes.json'), 'utf8')).elements)
  if (center)
    osm.push({
      name: tags.name,
      // near enough: the two states meet along the 92nd meridian
      st: center.lon < -92 ? 'MN' : 'WI',
      lat: center.lat,
      lon: center.lon,
      kinds: ['hike'],
      what: 'route=' + tags.route,
    });
const pools = {
  Overture: overture,
  OpenStreetMap: osm,
  // each kind comes from one source only
  Both: [
    ...overture.filter(({ kinds }) => !isOutdoors(kinds)),
    ...osm.filter(({ kinds }) => isOutdoors(kinds)),
  ],
};

/** Finds candidates by the words of their names; rare words count for more. */
function indexOf(pool) {
  const index = new Map();
  pool.forEach((candidate, i) => {
    for (const word of new Set(words(candidate.name))) {
      if (!index.has(word)) index.set(word, []);
      index.get(word).push(i);
    }
  });
  const weight = (word) => Math.log(1 + pool.length / (index.get(word)?.length ?? 0.5));
  const total = (list) => list.reduce((sum, word) => sum + weight(word), 0);
  return (name, where) => {
    const wanted = [...new Set(words(name))];
    const all = total(wanted);
    const found = new Map();
    for (const word of wanted)
      for (const i of index.get(word) ?? [])
        if (where(pool[i])) found.set(i, (found.get(i) ?? 0) + weight(word));
    return [...found].map(([i, common]) => ({
      ...pool[i],
      score: (2 * common) / (all + total([...new Set(words(pool[i].name))])),
    }));
  };
}

/** One answer from the candidates: kinds, and a position when they agree on one. */
function decide(candidates, threshold) {
  const best = Math.max(0, ...candidates.map(({ score }) => score));
  if (best < threshold) return { result: 'none' };
  const top = candidates.filter(({ score }) => score >= best - MARGIN);
  const first = top.find(({ score }) => score === best);
  const together = top.every((c) => distance(c, first) <= SAME_PLACE_M);
  // one place has the kinds of all its records; of several, only the kinds that most of them have
  const share = (kind) => top.filter((c) => c.kinds.includes(kind)).length / top.length;
  const kinds = [...new Set(top.flatMap((c) => c.kinds))].filter(
    (kind) => together || share(kind) >= MOST,
  );
  if (!kinds.length) return { result: 'several', top };
  return { result: together ? 'place' : 'kind', kinds, at: together ? first : null, top };
}

const reference = JSON.parse(readFileSync(referenceFile, 'utf8'));
const large = JSON.parse(readFileSync(join(data, 'large.json'), 'utf8'));
// places of an inventory that must not be passed on are listed by their number only
const trailheads = new Map(
  JSON.parse(readFileSync(join(data, 'trailheads.json'), 'utf8')).map((t) => [t.trailhead, t]),
);
for (const list of [reference.tune, reference.test])
  for (const place of list)
    if (place.trailhead) Object.assign(place, trailheads.get(place.trailhead));
const places = (listName === 'large' ? large.places : reference[listName]).filter(
  ({ kind }) => mode !== 'short' || kind === 'hike',
);
if (mode === 'short')
  for (const place of places)
    place.name = place.name.replace(
      / (State (Park|Trail|Recreation Area|Natural Area)|(Scientific and )?Natural Area|(Regional )?Trail|Trail ?head)$/i,
      '',
    );

// the rough positions are as far off as measured, in any direction
const errors = JSON.parse(readFileSync(join(data, 'errors.json'), 'utf8'))
  .filter((error) => error < 100_000)
  // DuckDB gives the rows in any order; the same hints are to be drawn each time
  .sort((a, b) => a - b);
const random = randomFrom(2080);
for (const place of places) {
  const off = errors[Math.floor(random() * errors.length)];
  const direction = random() * 2 * Math.PI;
  const perDegree = 111_195;
  place.hint = {
    lat: place.lat + (off * Math.cos(direction)) / perDegree,
    lon:
      place.lon + (off * Math.sin(direction)) / (perDegree * Math.cos((place.lat * Math.PI) / 180)),
  };
}

const METHODS = {
  'name and rough position': (place) => (c) => distance(c, place.hint) <= RADIUS_M,
  'name alone in the state': (place) => (c) => c.st === place.st,
};

/** Where one ends and the next begins is a matter of taste, in the reference as in the sources. */
const EAT_OR_DRINK = ['restaurant', 'cafe', 'bar'];
function judge(place, answer) {
  const kindRight = answer.kinds?.includes(place.kind) ?? false;
  const near = answer.at && distance(answer.at, place) <= toleranceOf(place);
  return {
    ...answer,
    verdict:
      answer.result === 'none' || answer.result === 'several'
        ? 'none'
        : !kindRight
          ? near &&
            EAT_OR_DRINK.includes(place.kind) &&
            answer.kinds.some((k) => EAT_OR_DRINK.includes(k))
            ? 'next kind'
            : 'wrong kind'
          : answer.at && !near
            ? 'wrong place'
            : answer.at
              ? 'right'
              : 'right kind only',
  };
}
const VERDICTS = ['right', 'right kind only', 'next kind', 'wrong place', 'wrong kind', 'none'];
const count = (verdicts) => VERDICTS.map((v) => verdicts.filter((x) => x === v).length);

const finders = Object.fromEntries(
  Object.entries(pools).map(([name, pool]) => [name, indexOf(pool)]),
);
console.log(
  'candidates',
  Object.entries(pools)
    .map(([n, p]) => n + ' ' + p.length)
    .join(', '),
);

const run = (pool, method, threshold = THRESHOLD, without = false) =>
  places.map((place) => {
    const where = METHODS[method](place);
    const here = (c) =>
      where(c) && !(without && distance(c, place) <= Math.max(1000, toleranceOf(place)));
    return judge(place, decide(finders[pool](place.name, here), threshold));
  });

if (['summary', 'missing', 'short'].includes(mode)) {
  console.log(['source', 'method', ...VERDICTS].join(' | '));
  for (const pool of Object.keys(pools))
    for (const method of Object.keys(METHODS)) {
      const verdicts = run(pool, method, THRESHOLD, mode === 'missing').map((a) => a.verdict);
      console.log([pool, method, ...count(verdicts)].join(' | '));
    }
  const byName = places.map((place) => {
    const kinds = kindsOfName(place.name);
    return !kinds.length ? 'none' : kinds.includes(place.kind) ? 'right' : 'wrong';
  });
  const of = (v) => byName.filter((x) => x === v).length;
  console.log(
    'kind from the words of the name: right',
    of('right'),
    'wrong',
    of('wrong'),
    'none',
    of('none'),
  );
  for (const pool of Object.keys(pools)) {
    const found = large.elsewhere.filter((name) =>
      ['place', 'kind'].includes(
        decide(
          finders[pool](name, () => true),
          THRESHOLD,
        ).result,
      ),
    );
    console.log(
      'places elsewhere found here by name alone,',
      pool,
      found.length,
      'of',
      large.elsewhere.length,
    );
  }
}
if (mode === 'thresholds')
  for (const pool of Object.keys(pools))
    for (const method of Object.keys(METHODS))
      for (const threshold of [0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 1])
        console.log(
          [
            pool,
            method,
            threshold,
            ...count(run(pool, method, threshold).map((a) => a.verdict)),
          ].join(' | '),
        );
if (mode === 'groups')
  for (const pool of Object.keys(pools))
    for (const method of Object.keys(METHODS)) {
      const answers = run(pool, method);
      for (const group of [...new Set(places.map((p) => p.group))]) {
        const mine = answers.filter((_, i) => places[i].group === group).map((a) => a.verdict);
        console.log([pool, method, group, mine.length, ...count(mine)].join(' | '));
      }
    }
if (mode === 'places')
  for (const pool of Object.keys(pools))
    for (const method of Object.keys(METHODS))
      run(pool, method).forEach((answer, i) => {
        if (answer.verdict === 'right') return;
        const place = places[i];
        const top = answer.top?.slice(0, 3).map((c) => {
          const away = Math.round(distance(c, place) / 100) / 10;
          return c.name + ' (' + c.what + ', ' + away + ' km, ' + c.score.toFixed(2) + ')';
        });
        console.log(
          [pool, method, answer.verdict, place.group, place.name, top?.join('; ') ?? ''].join(
            ' | ',
          ),
        );
      });
