/* global console, process, fetch, URLSearchParams, AbortSignal */
// One-off research (#208): the trailheads of Wisconsin's inventory, for the measurement only.
//
// The inventory's terms are a disclaimer and give no permission to pass it on, so none of its names
// and positions are in this repository: place-data-reference.json has the numbers of the entries
// used, and this script fetches them. One request, no retry.
//
// Usage: node scripts/research/place-data-trailheads.mjs DATA_DIRECTORY/trailheads.json
import { writeFileSync } from 'node:fs';

const out = process.argv[2];
if (!out) {
  console.error('usage: place-data-trailheads.mjs OUT.json');
  process.exit(2);
}
const answer = await fetch(
  'https://services5.arcgis.com/83GPubpIPhmSrWRQ/arcgis/rest/services/Trailheads/FeatureServer/8/query',
  {
    method: 'POST',
    headers: { 'user-agent': 'place-data-research/1.0' },
    body: new URLSearchParams({
      f: 'json',
      where: '1=1',
      outFields: 'OBJECTID,NAME',
      outSR: '4326',
      orderByFields: 'OBJECTID',
    }),
    signal: AbortSignal.timeout(90_000),
  },
);
const body = await answer.json();
if (!answer.ok || body.error) throw new Error('failed: ' + answer.status);
const trailheads = body.features
  .filter(({ attributes, geometry }) => attributes.NAME && geometry)
  .map(({ attributes, geometry }) => ({
    trailhead: attributes.OBJECTID,
    name: attributes.NAME.replace(/\s+/g, ' ').trim(),
    lat: Number(geometry.y.toFixed(4)),
    lon: Number(geometry.x.toFixed(4)),
  }));
writeFileSync(out, JSON.stringify(trailheads) + '\n');
console.log('trailheads', trailheads.length, 'cut off', body.exceededTransferLimit === true);
