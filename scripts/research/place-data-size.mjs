/* global console, process, Buffer */
// One-off research (#208): the size of a file with the named places of Wisconsin and Minnesota that
// the match test needs: name, kinds and position of each.
//
// Usage: node scripts/research/place-data-size.mjs DATA_DIRECTORY
import { createReadStream, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { KINDS, isOutdoors, kindsOfOsm, kindsOfOverture } from './place-data-kinds.mjs';
import { distance, words } from './place-data-lib.mjs';

const data = process.argv[2];
if (!data) {
  console.error('usage: place-data-size.mjs DATA_DIRECTORY');
  process.exit(2);
}
async function* lines(file) {
  for await (const line of createInterface({ input: createReadStream(join(data, file)) }))
    if (line) yield JSON.parse(line);
}

const overture = [];
for await (const p of lines('overture.ndjson')) {
  const kinds = kindsOfOverture(p);
  if (kinds.length && p.os !== 'permanently_closed' && !isOutdoors(kinds))
    overture.push({ ...p, kinds });
}
const osm = [];
for await (const p of lines('osm.ndjson')) {
  const kinds = kindsOfOsm(p.tags, p.name);
  if (kinds.length && isOutdoors(kinds)) osm.push({ ...p, kinds });
}
for (const { tags, center } of JSON.parse(readFileSync(join(data, 'routes.json'), 'utf8')).elements)
  if (center)
    osm.push({
      name: tags.name,
      lat: center.lat,
      lon: center.lon,
      st: center.lon < -92 ? 'MN' : 'WI',
      kinds: ['hike'],
    });

/** One record for the same name and kinds within a kilometre. */
function once(places) {
  const kept = new Map();
  return places.filter((place) => {
    const key = words(place.name).join(' ') + '|' + place.kinds.join();
    const same = kept.get(key) ?? [];
    if (same.some((other) => distance(other, place) < 1000)) return false;
    kept.set(key, [...same, place]);
    return true;
  });
}

/** Sorted by name; kinds as a bit set; position in units of 0.0001 degrees, about 10 m. */
function file(places) {
  const sorted = places.toSorted((a, b) => (a.name < b.name ? -1 : 1));
  const column = (of) => sorted.map(of).join('\n');
  return Buffer.from(
    [
      column((p) => p.name.replaceAll('\n', ' ')),
      column((p) => p.kinds.reduce((bits, kind) => bits | (1 << KINDS.indexOf(kind)), 0)),
      column((p) => Math.round(p.lat * 1e4)),
      column((p) => Math.round(p.lon * 1e4)),
    ].join('\n\n'),
  );
}
const mb = (bytes) => (bytes / 1e6).toFixed(2);
console.log('file | records | after dropping repeats | MB | gzip MB | brotli MB');
for (const [name, places] of [
  ['Overture, businesses, WI', overture.filter((p) => p.st === 'WI')],
  ['Overture, businesses, MN', overture.filter((p) => p.st === 'MN')],
  [
    'Overture, businesses without shops, both states',
    overture.filter((p) => !p.kinds.includes('shop')),
  ],
  ['Overture, businesses, both states', overture],
  ['OpenStreetMap, outdoors, both states', osm],
]) {
  const kept = once(places);
  const bytes = file(kept);
  const brotli = brotliCompressSync(bytes, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 9, [constants.BROTLI_PARAM_LGWIN]: 24 },
  });
  console.log(
    [
      name,
      places.length,
      kept.length,
      mb(bytes.length),
      mb(gzipSync(bytes, { level: 9 }).length),
      mb(brotli.length),
    ].join(' | '),
  );
}
