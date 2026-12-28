/* global console, process, setTimeout, URLSearchParams, Buffer, performance, AbortSignal */
// One-off research (#155): what it takes to load all parcels of an area from the three parcel
// services. Records are parsed in memory and thrown away: only counts, sizes and times are written,
// never an owner name or a parcel. Not a test: tests replay recordings and never call live services.
//
// Gentle on purpose: one request at a time with a pause, at most 55 per run, no retries, and
// the run ends at the first answer that is not a plain success.
//
// Usage: node scripts/research/parcel-area-loading.mjs wi|mn-metro|mn-statewide [mode [place]]
// With a mode it compares the pages of a few 2 km boxes with the ids that the service lists: "check" asks
// as the app does, "ordered" sorts the pages by OBJECTID, "no-outline" leaves the geometry out and
// "full-outline" does not generalise it.
// Prints one JSON line per request to stdout.
import { request } from 'node:https';
import { gunzipSync } from 'node:zlib';
import { boundaryFrom, toOutline } from '../../packages/core/src/land/outline.ts';

const BUDGET = 55;
const PAUSE_MS = 3000;
const TIMEOUT_MS = 60_000;
/** Pages of one area; more means that the area is too large to be of use. */
const PAGES = 5;
/** Metres of one degree of latitude, near enough for a box. */
const DEGREE_M = 111_200;

const METC = 'https://arcgis.metc.state.mn.us/data1/rest/services/parcels/Parcels/FeatureServer';

/** Fields as the adapters ask for them. Centres are public places, at about 100 m or better. */
const SOURCES = {
  wi: {
    fields: 'PARCELID,OWNERNME1,OWNERNME2,AUXCLASS,CONAME,PLACENAME,LOADDATE',
    layers: () => [
      'https://services3.arcgis.com/n6uYoouQZW75n5WI/arcgis/rest/services/Wisconsin_Statewide_Parcels_DB/FeatureServer/0',
    ],
    places: [
      { name: 'Milwaukee City Hall', kind: 'dense city', lat: 43.0418, lon: -87.9097 },
      {
        name: 'State Capitol, Madison',
        kind: 'city centre between lakes',
        lat: 43.0747,
        lon: -89.3842,
        paged: true,
      },
      { name: 'Wauwatosa, civic centre', kind: 'suburb', lat: 43.0498, lon: -88.0076 },
      { name: 'Mud Lake, Columbia County', kind: 'rural', lat: 43.4102, lon: -89.2919, wide: true },
      {
        name: "Devil's Lake State Park",
        kind: 'lake and park',
        lat: 43.418,
        lon: -89.73,
        wide: true,
      },
    ],
  },
  'mn-metro': {
    fields: 'COUNTY_PIN,OWNER_NAME,OWNER_MORE,CO_NAME,CTU_NAME,EXP_DATE',
    // the boxes of the adapter (minnesota-parcels.ts), with its margin
    layers: (box) =>
      [
        [0, 45.0355, 45.4146, -93.5127, -93.0185],
        [1, 44.6355, 44.9785, -94.0126, -93.5202],
        [2, 44.4691, 44.9233, -93.3297, -92.7319],
        [3, 44.7855, 45.2457, -93.768, -93.1774],
        [4, 44.8877, 45.1246, -93.2279, -92.9841],
        [5, 44.5431, 44.8127, -93.91, -93.278],
        [6, 44.7473, 45.2969, -93.0205, -92.7408],
      ]
        .filter(
          ([, south, north, west, east]) =>
            box.south <= north + 0.01 &&
            box.north >= south - 0.01 &&
            box.west <= east + 0.01 &&
            box.east >= west - 0.01,
        )
        .map(([layer]) => METC + '/' + layer),
    places: [
      {
        name: 'Minneapolis City Hall',
        kind: 'dense city',
        lat: 44.9773,
        lon: -93.2654,
        paged: true,
      },
      { name: 'Woodbury, civic centre', kind: 'suburb', lat: 44.9239, lon: -92.943 },
      { name: 'Lake Rebecca Park Reserve', kind: 'rural', lat: 45.068, lon: -93.758, wide: true },
      { name: 'Lake Harriet', kind: 'lake in a city', lat: 44.922, lon: -93.3055, paged: true },
      { name: 'Harriet Island', kind: 'river', lat: 44.9366, lon: -93.0964 },
    ],
  },
  'mn-statewide': {
    fields: 'county_pin,owner_name,owner_more,co_code,co_name,ctu_name,postcomm,exp_date',
    layers: () => [
      'https://enterprise.gisdata.mn.gov/aghost/rest/services/us_mn_state_mngeo/plan_parcels_open/FeatureServer/0',
    ],
    places: [
      { name: 'Duluth City Hall', kind: 'dense city', lat: 46.784, lon: -92.102, paged: true },
      {
        name: 'Olmsted Government Center, Rochester',
        kind: 'town centre',
        lat: 44.0198,
        lon: -92.46,
      },
      { name: 'Quarry Hill Park, Rochester', kind: 'suburb', lat: 44.034, lon: -92.433 },
      { name: 'Whitewater State Park', kind: 'rural', lat: 44.055, lon: -92.045, wide: true },
      { name: 'Canal Park, Duluth', kind: 'lake shore', lat: 46.779, lon: -92.093, wide: true },
    ],
  },
};

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** POST with gzip; the sizes on the wire and unpacked, and the time to the last byte. */
function post(url, params) {
  const body = new URLSearchParams(params).toString();
  return new Promise((resolve, reject) => {
    const started = performance.now();
    const sent = request(
      url,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'content-length': Buffer.byteLength(body),
          'accept-encoding': 'gzip',
          'user-agent': 'parcel-area-research',
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
      (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('error', reject);
        response.on('end', () => {
          const wire = Buffer.concat(chunks);
          const zipped = response.headers['content-encoding'] === 'gzip';
          const plain = zipped ? gunzipSync(wire) : wire;
          resolve({
            status: response.statusCode,
            ms: Math.round(performance.now() - started),
            wire: wire.length,
            bytes: plain.length,
            text: plain.toString('utf8'),
            units: response.headers['x-esri-org-request-units-per-min'],
          });
        });
      },
    );
    sent.on('error', reject);
    sent.end(body);
  });
}

function boxAround({ lat, lon }, side) {
  const north = side / 2 / DEGREE_M;
  const east = north / Math.cos((lat * Math.PI) / 180);
  return { south: lat - north, north: lat + north, west: lon - east, east: lon + east };
}

let requests = 0;

/** One page of one layer. Writes its figures and returns the features. */
async function page(source, layer, box, offset, row, more) {
  if (requests >= BUDGET) throw new Error('budget of ' + BUDGET + ' requests used up');
  requests++;
  await sleep(PAUSE_MS);
  const answer = await post(layer + '/query', {
    f: 'json',
    where: '1=1',
    geometry: [box.west, box.south, box.east, box.north].map((n) => n.toFixed(5)).join(','),
    geometryType: 'esriGeometryEnvelope',
    inSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: 'OBJECTID,' + source.fields,
    returnGeometry: 'true',
    outSR: '4326',
    geometryPrecision: '6',
    maxAllowableOffset: '0.00001',
    resultOffset: String(offset),
    ...more,
  });
  const started = performance.now();
  const parsed = answer.status === 200 ? JSON.parse(answer.text) : undefined;
  if (!parsed || parsed.error) {
    const why = parsed?.error
      ? JSON.stringify(parsed.error).slice(0, 200)
      : 'HTTP ' + answer.status;
    console.log(JSON.stringify({ ...row, offset, refused: why, ms: answer.ms }));
    throw new Error('stopping at the first refusal: ' + why);
  }
  const idField = parsed.objectIdFieldName ?? Object.keys(parsed.fieldAliases ?? {})[0];
  const features = parsed.features.map((feature) => ({
    id: feature.attributes[idField] ?? feature.attributes.OBJECTID ?? feature.attributes.objectid,
    outline: toOutline(feature.geometry?.rings),
    bytes: JSON.stringify(feature).length,
  }));
  const parseMs = Math.round(performance.now() - started);
  const vertices = (outline) => outline?.flat().reduce((sum, ring) => sum + ring.length, 0) ?? 0;
  const span = (outline) => {
    const all = outline?.flat(2) ?? [];
    if (all.length === 0) return 0;
    const lons = all.map(([lon]) => lon);
    const lats = all.map(([, lat]) => lat);
    const wide =
      (Math.max(...lons) - Math.min(...lons)) * Math.cos((box.south * Math.PI) / 180) * DEGREE_M;
    return Math.round(Math.max(wide, (Math.max(...lats) - Math.min(...lats)) * DEGREE_M));
  };
  const largest = features.reduce((a, b) => (b.bytes > (a?.bytes ?? 0) ? b : a), undefined);
  console.log(
    JSON.stringify({
      ...row,
      offset,
      ms: answer.ms,
      parseMs,
      wire: answer.wire,
      bytes: answer.bytes,
      records: features.length,
      differentIds: new Set(features.map(({ id }) => id)).size,
      idRange: [
        Math.min(...features.map(({ id }) => id)),
        Math.max(...features.map(({ id }) => id)),
      ],
      unsorted: features.filter(({ id }, i) => i > 0 && id < features[i - 1].id).length,
      cut: Boolean(parsed.exceededTransferLimit),
      withoutOutline: features.filter(({ outline }) => !outline).length,
      vertices: features.reduce((sum, { outline }) => sum + vertices(outline), 0),
      largestBytes: largest?.bytes ?? 0,
      largestVertices: vertices(largest?.outline),
      largestSpanM: span(largest?.outline),
      units: answer.units,
    }),
  );
  return { features, cut: Boolean(parsed.exceededTransferLimit) };
}

/** All pages of all layers that a box touches. */
async function area(source, place, side, variant = 'as the app', more = {}) {
  const box = boxAround(place, side);
  const all = new Map();
  for (const layer of source.layers(box)) {
    let offset = 0;
    for (let n = 0; n < PAGES; n++) {
      const row = {
        place: place.name,
        kind: place.kind,
        side,
        variant,
        layer: layer.split('/').at(-1),
      };
      const { features, cut } = await page(source, layer, box, offset, row, more);
      for (const feature of features) all.set(layer + ':' + feature.id, feature.outline);
      if (!cut) break;
      offset += features.length;
    }
  }
  return all;
}

/** How far the corners of the full outlines lie from the simplified ones, in metres. */
function deviation(full, simple) {
  const away = [];
  let lost = 0;
  for (const [id, outline] of full) {
    const other = simple.get(id);
    if (!outline) continue;
    if (!other) {
      lost++;
      continue;
    }
    const corners = outline.flat(2);
    const step = Math.max(1, Math.ceil(corners.length / 500));
    for (let i = 0; i < corners.length; i += step) {
      const [lon, lat] = corners[i];
      away.push(boundaryFrom({ lat, lon }, other).metres);
    }
  }
  away.sort((a, b) => a - b);
  const at = (share) => Number((away[Math.floor((away.length - 1) * share)] ?? 0).toFixed(1));
  return { corners: away.length, p95: at(0.95), p99: at(0.99), max: at(1), lost };
}

/** The ids of the parcels that the service itself finds in the box, over its layers. */
async function listed(source, box) {
  const ids = new Set();
  for (const layer of source.layers(box)) {
    if (requests >= BUDGET) throw new Error('budget of ' + BUDGET + ' requests used up');
    requests++;
    await sleep(PAUSE_MS);
    const answer = await post(layer + '/query', {
      f: 'json',
      where: '1=1',
      geometry: [box.west, box.south, box.east, box.north].map((n) => n.toFixed(5)).join(','),
      geometryType: 'esriGeometryEnvelope',
      inSR: '4326',
      spatialRel: 'esriSpatialRelIntersects',
      returnIdsOnly: 'true',
    });
    const parsed = answer.status === 200 ? JSON.parse(answer.text) : undefined;
    if (!Array.isArray(parsed?.objectIds))
      throw new Error('stopping: no ids, HTTP ' + answer.status);
    for (const id of parsed.objectIds) ids.add(layer + ':' + id);
  }
  return ids;
}

/** Whether a parcel has a side that enters the box, or surrounds it. */
function touches(outline, { south, north, west, east }) {
  const enters = ([x1, y1], [x2, y2]) => {
    let from = 0;
    let to = 1;
    for (const [step, room] of [
      [x1 - x2, x1 - west],
      [x2 - x1, east - x1],
      [y1 - y2, y1 - south],
      [y2 - y1, north - y1],
    ]) {
      if (step === 0 && room < 0) return false;
      if (step < 0) from = Math.max(from, room / step);
      if (step > 0) to = Math.min(to, room / step);
    }
    return from <= to;
  };
  if (outline.flat().some((ring) => ring.some((point, i) => i > 0 && enters(ring[i - 1], point))))
    return true;
  return boundaryFrom({ lat: south, lon: west }, outline).inside;
}

/** Whether the parcels that the pages left out really lie in the box: asks for them by id. */
async function lookAt(source, place, box, missing) {
  for (const layer of source.layers(box)) {
    const ids = missing.filter((key) => key.startsWith(layer + ':'));
    if (ids.length === 0) continue;
    const row = { place: place.name, variant: 'by id', asked: ids.length };
    const { features } = await page(source, layer, box, 0, row, {
      geometry: '',
      objectIds: ids.map((key) => key.slice(layer.length + 1)).join(','),
    });
    console.log(
      JSON.stringify({
        ...row,
        returned: features.length,
        inBox: features.filter(({ outline }) => outline && touches(outline, box)).length,
      }),
    );
  }
}

const source = SOURCES[process.argv[2]];
if (!source) throw new Error('usage: parcel-area-loading.mjs ' + Object.keys(SOURCES).join('|'));
const [mode, only] = process.argv.slice(3);
const CHECKS = {
  check: {},
  ordered: { orderByFields: 'OBJECTID' },
  'no-outline': { returnGeometry: 'false' },
  'full-outline': { maxAllowableOffset: '0' },
};
if (mode) {
  // Do the pages of a 2 km box, put together, hold every parcel that the service lists?
  const more = CHECKS[mode];
  if (!more) throw new Error('modes: ' + Object.keys(CHECKS).join(', '));
  for (const place of source.places.filter(
    ({ name, paged }) => paged && (!only || name === only),
  )) {
    const found = await area(source, place, 2000, mode, more);
    const box = boxAround(place, 2000);
    const all = await listed(source, box);
    const missing = [...all].filter((id) => !found.has(id));
    if (missing.length > 0) await lookAt(source, place, box, missing);
    console.log(
      JSON.stringify({
        place: place.name,
        mode,
        paged: found.size,
        listed: all.size,
        missing: missing.length,
      }),
    );
  }
  console.log(JSON.stringify({ requests }));
  process.exit(0);
}
const kept = new Map();
for (const side of [500, 1000, 2000]) {
  for (const place of source.places) {
    const found = await area(source, place, side);
    if (side === 1000) kept.set(place.name, found);
  }
}
for (const place of source.places.filter(({ wide }) => wide)) await area(source, place, 4000);
// Coarser outlines, in the dense city and at the water or park: about 5 and 10 m.
for (const place of [source.places[0], source.places.at(-1)]) {
  for (const [variant, offset] of [
    ['5 m', '0.00005'],
    ['10 m', '0.0001'],
  ]) {
    const simple = await area(source, place, 1000, variant, { maxAllowableOffset: offset });
    console.log(
      JSON.stringify({
        place: place.name,
        variant,
        deviation: deviation(kept.get(place.name), simple),
      }),
    );
  }
}
console.log(JSON.stringify({ requests }));
