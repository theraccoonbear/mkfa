/* global console, fetch, setTimeout, URLSearchParams, AbortSignal */
// One-off research (#132, ADR-1008): counts of parcels and of withheld owner names per county in
// the live Wisconsin statewide parcel layer, from statistics queries only. No records, no names.
// Not a test: tests replay recordings and never call live services.
//
// Usage: MKFA_DEV_NET=1 scripts/dev.sh node scripts/research/wi-parcel-completeness.mjs
// Prints the layer metadata and one table of aggregate counts per county.
const LAYER =
  'https://services3.arcgis.com/n6uYoouQZW75n5WI/arcgis/rest/services/Wisconsin_Statewide_Parcels_DB/FeatureServer/0';
const PAUSE_MS = 1500;
const ATTEMPTS = 4;
const REDACTED = "OWNERNME1 = 'NOT AVAILABLE'";
const BLANK = "(OWNERNME1 IS NULL OR OWNERNME1 = '')";

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function call(path, params) {
  for (let attempt = 1; ; attempt++) {
    try {
      await sleep(PAUSE_MS);
      const response = await fetch(LAYER + path, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ f: 'json', ...params }),
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const body = await response.json();
      if (body.error) throw new Error('service error ' + JSON.stringify(body.error).slice(0, 200));
      return body;
    } catch (error) {
      if (attempt >= ATTEMPTS) throw error;
      console.error('retry ' + attempt + ': ' + error.message);
      await sleep(5000 * attempt);
    }
  }
}

/** Rows of a statistics query grouped by the given fields: [{...group, count}]. */
async function grouped(where, groups) {
  const body = await call('/query', {
    where,
    groupByFieldsForStatistics: groups.join(','),
    outStatistics: JSON.stringify([
      { statisticType: 'count', onStatisticField: 'OBJECTID', outStatisticFieldName: 'n' },
    ]),
    orderByFields: groups.join(','),
  });
  if (body.exceededTransferLimit) throw new Error('result was cut at the transfer limit');
  return body.features.map(({ attributes }) => attributes);
}

async function total(where) {
  return (await call('/query', { where, returnCountOnly: 'true' })).count;
}

const meta = await call('', {});
const all = await total('1=1');
const redactedAll = await total(REDACTED);
const blankAll = await total(BLANK);
const parcels = await grouped('1=1', ['CONAME']);
const redacted = await grouped(REDACTED, ['CONAME']);
const blank = await grouped(BLANK, ['CONAME']);
const loads = await grouped('1=1', ['CONAME', 'LOADDATE']);

const by = (rows) => new Map(rows.map((row) => [row.CONAME, row.n]));
const redactedBy = by(redacted);
const blankBy = by(blank);
const loadBy = new Map();
for (const { CONAME, LOADDATE, n } of loads) {
  loadBy.set(CONAME, [...(loadBy.get(CONAME) ?? []), LOADDATE + ' (' + n + ')']);
}

console.log(
  JSON.stringify(
    {
      queried: new Date().toISOString(),
      name: meta.name,
      lastEditDate: meta.editingInfo?.lastEditDate
        ? new Date(meta.editingInfo.lastEditDate).toISOString()
        : null,
      dataLastEditDate: meta.editingInfo?.dataLastEditDate
        ? new Date(meta.editingInfo.dataLastEditDate).toISOString()
        : null,
      maxRecordCount: meta.maxRecordCount,
      parcels: all,
      redacted: redactedAll,
      blank: blankAll,
      counties: parcels.length,
    },
    null,
    1,
  ),
);
console.log('| County | Parcels | NOT AVAILABLE | Blank | Withheld share | LOADDATE (parcels) |');
console.log('|---|---:|---:|---:|---:|---|');
for (const { CONAME, n } of parcels) {
  const r = redactedBy.get(CONAME) ?? 0;
  const b = blankBy.get(CONAME) ?? 0;
  const share = ((100 * (r + b)) / n).toFixed(1) + '%';
  console.log(
    '| ' +
      [CONAME ?? '(none)', n, r, b, share, (loadBy.get(CONAME) ?? []).join(', ')].join(' | ') +
      ' |',
  );
}
