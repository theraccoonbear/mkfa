/* global console, process, fetch, setTimeout, URLSearchParams, AbortSignal */
// One-off research (#208): a made-up list of public places in Wisconsin and Minnesota with their
// kind and position, drawn at random from sources that are not among the candidates.
//
// - Restaurants, cafes, bars, lodging and museums: listings of the English Wikivoyage, from its dump
//   (dumps.wikimedia.org, enwikivoyage-latest-pages-articles.xml.bz2), unpacked on stdin.
// - Parks, state parks, trails and natural areas: PAD-US 4.1, names and centres only.
// - Trailheads: the inventory of trailheads of Wisconsin and the trailheads that PAD-US names.
//
// Five requests to one ArcGIS service, one at a time with a pause and no retry.
//
// Usage: bzcat DUMP.xml.bz2 | node scripts/research/place-data-reference.mjs STATES.ndjson TRAILHEADS.json OUT.json LARGE.json
// OUT.json gets two lists that share no place: "tune" for setting the threshold and "test" for the
// result. LARGE.json gets up to 200 more of each group, and names of places elsewhere in the world.
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { randomFrom, words } from './place-data-lib.mjs';

const [statesFile, trailheadsFile, outFile, largeFile] = process.argv.slice(2);
if (!largeFile) {
  console.error(
    'usage: bzcat DUMP | place-data-reference.mjs STATES.ndjson TRAILHEADS.json OUT.json LARGE.json',
  );
  process.exit(2);
}
const PADUS =
  'https://services.arcgis.com/v01gqwM5QqNysAAi/ArcGIS/rest/services/Manager_Name_PADUS/FeatureServer/0/query';

/** How many of each group go into each list: [Wisconsin, Minnesota]. */
const WANTED = {
  trailhead: [9, 3],
  trail: [5, 5],
  'state park': [4, 4],
  'natural area': [6, 7],
  'local park': [6, 6],
  restaurant: [7, 7],
  cafe: [3, 4],
  bar: [3, 3],
  lodging: [5, 5],
  museum: [4, 4],
};
const KIND = {
  trailhead: 'hike',
  trail: 'hike',
  'state park': 'hike',
  'natural area': 'hike',
  'local park': 'park',
};

// --- states
const outlines = readFileSync(statesFile, 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line))
  .map(({ st, g }) => {
    const { type, coordinates } = typeof g === 'string' ? JSON.parse(g) : g;
    return { st, polygons: type === 'Polygon' ? [coordinates] : coordinates };
  });
function stateAt(lon, lat) {
  const inside = (ring) => {
    let odd = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [x1, y1] = ring[i];
      const [x2, y2] = ring[j];
      if (y1 > lat !== y2 > lat && lon < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1) odd = !odd;
    }
    return odd;
  };
  return outlines.find(({ polygons }) => polygons.some(([outer]) => inside(outer)))?.st ?? null;
}

const groups = Object.fromEntries(Object.keys(WANTED).map((name) => [name, []]));
const elsewhere = [];

// --- Wikivoyage
const CAFE = /\b(caf[eé]|coffee\w*|bakery|espresso|tea|ice cream|custard)\b/i;
const BAR = /\b(bar|pub|tavern|brewery|brewing|taproom|saloon|ale house|beer)\b/i;
const MUSEUM = /\b(museum|historical society|art (center|institute|gallery))\b/i;
const NO_LODGING = /\b(camp|campground|park|rv)\b/i;
function listing(section, text, page) {
  const fields = new Map(
    text
      .split(/\|(?![^[]*\]\])/)
      .map((part) => part.split('='))
      .map(([key, ...value]) => [key.trim().toLowerCase(), value.join('=').trim()]),
  );
  const name = fields
    .get('name')
    ?.replaceAll('&amp;', '&')
    .replaceAll(/['[\]]{2,}/g, '');
  const lat = Number.parseFloat(fields.get('lat'));
  const lon = Number.parseFloat(fields.get('long'));
  if (!name || /[&{<|]\w+;|[{<|]/.test(name) || !Number.isFinite(lat) || !Number.isFinite(lon))
    return;
  const st = stateAt(lon, lat);
  const group =
    section === 'sleep'
      ? NO_LODGING.test(name)
        ? null
        : 'lodging'
      : section === 'see' || section === 'do'
        ? MUSEUM.test(name)
          ? 'museum'
          : null
        : CAFE.test(name)
          ? 'cafe'
          : section === 'drink' || BAR.test(name)
            ? 'bar'
            : 'restaurant';
  if (!group) return;
  if (st) groups[group].push({ name, st, lat, lon, from: 'Wikivoyage: ' + page });
  else if (section !== 'see') elsewhere.push({ name });
}
let page = '';
let article = false;
let open = '';
const LISTING = /\{\{\s*(eat|drink|sleep|see|do)\b/i;
for await (const line of createInterface({ input: process.stdin })) {
  const title = /<title>(.*?)<\/title>/.exec(line)?.[1];
  if (title) [page, article, open] = [title, false, ''];
  if (line.includes('<ns>0</ns>')) article = true;
  if (!article) continue;
  if (open || LISTING.test(line)) open += line + ' ';
  // a listing ends where its braces do
  while (open) {
    const start = open.search(LISTING);
    if (start < 0) {
      open = '';
      break;
    }
    let depth = 0;
    let end = -1;
    for (let i = start; i < open.length - 1; i += 1) {
      const two = open.slice(i, i + 2);
      if (two === '{{' || two === '}}') {
        depth += two === '{{' ? 1 : -1;
        i += 1;
        if (!depth) {
          end = i + 1;
          break;
        }
      }
    }
    if (end < 0) {
      if (open.length > 20_000) open = '';
      break;
    }
    const text = open.slice(start + 2, end - 2);
    listing(text.trim().split(/[\s|]/)[0].toLowerCase(), text, page);
    open = open.slice(end);
  }
}

// --- PAD-US and the trailheads
let requests = 0;
async function ask(url, parameters) {
  if (requests++) await new Promise((done) => setTimeout(done, 2000));
  const answer = await fetch(url, {
    method: 'POST',
    headers: { 'user-agent': 'place-data-research/1.0' },
    body: new URLSearchParams({ f: 'json', outSR: '4326', ...parameters }),
    signal: AbortSignal.timeout(90_000),
  });
  const body = await answer.json();
  if (!answer.ok || body.error)
    throw new Error('failed: ' + answer.status + ' ' + body.error?.message);
  return body;
}
const units = new Map();
for (let offset = 0, more = true; more; offset += 2000) {
  const { features, exceededTransferLimit } = await ask(PADUS, {
    where:
      "State_Nm IN ('WI','MN') AND Category='Fee' AND (Des_Tp IN ('LP','SP','LREC') " +
      "OR Loc_Ds LIKE '%Natural Area%' OR Unit_Nm LIKE '%Natural Area%' OR Unit_Nm LIKE '%Trail%')",
    outFields: 'Unit_Nm,Des_Tp,Loc_Ds,State_Nm,GIS_Acres,Pub_Access',
    returnGeometry: 'false',
    returnCentroid: 'true',
    orderByFields: 'OBJECTID',
    resultOffset: String(offset),
  });
  for (const { attributes: a, centroid } of features) {
    if (!centroid || !a.Unit_Nm || a.Pub_Access === 'XA') continue;
    const key = a.State_Nm + a.Unit_Nm;
    // the largest of the parts stands for the unit
    if ((units.get(key)?.acres ?? -1) >= a.GIS_Acres) continue;
    units.set(key, {
      name: a.Unit_Nm.replace(/\s+/g, ' ').replace('State Scientific', 'Scientific'),
      st: a.State_Nm,
      lat: centroid.y,
      lon: centroid.x,
      acres: a.GIS_Acres,
      type: a.Des_Tp,
      from: 'PAD-US 4.1',
    });
  }
  more = exceededTransferLimit === true;
}
const capitals = (name) => name === name.toUpperCase();
for (const { type, acres, ...unit } of units.values()) {
  const { name } = unit;
  if (capitals(name) || /\d|corridor|golf|unknown/i.test(name)) continue;
  const group = /trail ?head$/i.test(name)
    ? 'trailhead'
    : /\btrail$/i.test(name)
      ? 'trail'
      : /\b(State Park|State Recreation Area)$/.test(name)
        ? 'state park'
        : /\b\w+ (State Natural Area|Scientific and Natural Area)$/.test(name)
          ? 'natural area'
          : type === 'LP' && acres > 1 && /\b(Park|Preserve|Nature Center)$/.test(name)
            ? 'local park'
            : null;
  if (group) groups[group].push(unit);
}
// only the number of such a place goes into OUT.json (see place-data-trailheads.mjs)
for (const { trailhead, name, lat, lon } of JSON.parse(readFileSync(trailheadsFile, 'utf8'))) {
  if (!/trail ?head$/i.test(name) || /\d/.test(name)) continue;
  const st = stateAt(lon, lat);
  if (st) groups.trailhead.push({ trailhead, name, st, lat, lon });
}

// --- the draw
const random = randomFrom(208);
const lists = { tune: [], test: [] };
const large = { places: [], elsewhere: [] };
const entry = (place, group) => ({
  ...place,
  group,
  kind: KIND[group] ?? group,
  lat: Number(place.lat.toFixed(4)),
  lon: Number(place.lon.toFixed(4)),
});
const draw = (pool) => pool.splice(Math.floor(random() * pool.length), 1)[0];
for (const [group, [wisconsin, minnesota]] of Object.entries(WANTED)) {
  for (const [st, count] of [
    ['WI', wisconsin],
    ['MN', minnesota],
  ]) {
    const seen = new Set();
    const pool = groups[group]
      .filter((place) => place.st === st)
      .filter(({ name }) => !seen.has(words(name).join(' ')) && seen.add(words(name).join(' ')));
    console.log(group, st, 'pool', pool.length);
    for (const list of ['test', 'tune'])
      for (let n = 0; n < count && pool.length; n += 1) lists[list].push(entry(draw(pool), group));
    for (let n = 0; n < 100 && pool.length; n += 1) large.places.push(entry(draw(pool), group));
  }
}
// names of places elsewhere in the world, to see how often they are found here by mistake
for (let n = 0; n < 1000; n += 1) large.elsewhere.push(draw(elsewhere).name);
const SOURCES = {
  'PAD-US 4.1': 'U.S. Geological Survey, public domain',
  Wikivoyage:
    'Listings of the English Wikivoyage, by its authors, https://en.wikivoyage.org; these entries ' +
    'are under CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/',
  trailhead:
    "Number in Wisconsin's inventory of trailheads, which gives no permission to pass it on; " +
    'place-data-trailheads.mjs fetches it',
};
const withoutInventory = (list) =>
  list.map(({ trailhead, st, group, kind, ...rest }) =>
    trailhead ? { trailhead, st, group, kind } : { ...rest, st, group, kind },
  );
writeFileSync(
  outFile,
  JSON.stringify(
    { sources: SOURCES, tune: withoutInventory(lists.tune), test: withoutInventory(lists.test) },
    null,
    1,
  ) + '\n',
);
writeFileSync(largeFile, JSON.stringify(large));
console.log('requests', requests, lists.tune.length, lists.test.length, large.places.length);
