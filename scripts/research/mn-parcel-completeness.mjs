/* global console, fetch, setTimeout, URLSearchParams, AbortSignal */
// One-off research (#143, ADR-1133): how full the owner fields of the Minnesota statewide parcel
// compilation are per county, from statistics queries only. No records, no names.
// Not a test: tests replay recordings and never call live services.
//
// Usage: MKFA_DEV_NET=1 scripts/dev.sh node scripts/research/mn-parcel-completeness.mjs
// Prints one table of aggregate counts per county, then the extent of each county's parcels.
const SERVICE =
  'https://enterprise.gisdata.mn.gov/aghost/rest/services/us_mn_state_mngeo/plan_parcels_open/FeatureServer';
const PAUSE_MS = 1500;
const ATTEMPTS = 4;
/** The seven counties of the Metropolitan Council's service (ADR-1019, #137). */
const METRO = ['27003', '27019', '27037', '27053', '27123', '27139', '27163'];
/** Empty owner fields on more than this share of a county's parcels keep it off. */
const MOST_EMPTY = 0.1;

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function call(path, params) {
  for (let attempt = 1; ; attempt++) {
    try {
      await sleep(PAUSE_MS);
      const response = await fetch(SERVICE + path, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ f: 'json', ...params }),
        signal: AbortSignal.timeout(120_000),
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

const day = (ms) => (typeof ms === 'number' ? new Date(ms).toISOString().slice(0, 10) : '');

/** Count of parcels per county code where the clause holds. */
async function perCounty(where, more = []) {
  const body = await call('/0/query', {
    where,
    groupByFieldsForStatistics: 'co_code',
    outStatistics: JSON.stringify([
      { statisticType: 'count', onStatisticField: 'objectid', outStatisticFieldName: 'n' },
      ...more,
    ]),
  });
  if (body.exceededTransferLimit) throw new Error('result was cut at the transfer limit');
  return new Map(body.features.map(({ attributes }) => [attributes.co_code, attributes]));
}

const empty = (field) => '(' + field + ' IS NULL OR ' + field + " = '')";
const parcels = await perCounty('1=1', [
  { statisticType: 'min', onStatisticField: 'exp_date', outStatisticFieldName: 'oldest' },
  { statisticType: 'max', onStatisticField: 'exp_date', outStatisticFieldName: 'newest' },
]);
const noOwner = await perCounty(empty('owner_name'));
const noTaxpayer = await perCounty(empty('tax_name'));
const moreOwner = await perCounty("owner_more IS NOT NULL AND owner_more <> ''");
const unknown = await perCounty(
  "UPPER(owner_name) IN ('UNKNOWN', 'UNKNOWN OWNER', 'OWNER UNKNOWN')",
);
const joined = await perCounty("owner_name LIKE '% | %'");
const counties = await call('/1/query', {
  where: '1=1',
  outFields: 'countyfips,countyname,acqdate,gac_open_approval',
  returnGeometry: 'false',
  orderByFields: 'countyname',
});

const count = (map, code) => map.get(code)?.n ?? 0;
const enabled = [];
console.log(
  '| County | Code | Parcels | Empty owner_name | Share | Empty tax_name | owner_more | "Unknown" | Joined by " \\| " | exp_date | Acquired | Enabled |',
);
console.log('|---|---|---:|---:|---:|---:|---:|---:|---:|---|---|---|');
for (const { attributes: county } of counties.features) {
  const code = '27' + county.countyfips;
  const row = parcels.get(code);
  if (!row) continue;
  const share = count(noOwner, code) / row.n;
  const reason = METRO.includes(code) ? 'metro' : share > MOST_EMPTY ? 'no' : 'yes';
  if (reason === 'yes') enabled.push(code);
  const dates =
    row.oldest === row.newest ? day(row.oldest) : day(row.oldest) + ' to ' + day(row.newest);
  console.log(
    '| ' +
      [
        county.countyname,
        code,
        row.n,
        count(noOwner, code),
        (100 * share).toFixed(1) + '%',
        count(noTaxpayer, code),
        count(moreOwner, code),
        count(unknown, code),
        count(joined, code),
        dates || 'empty',
        day(county.acqdate),
        reason,
      ].join(' | ') +
      ' |',
  );
}
const absent = counties.features
  .map(({ attributes }) => attributes)
  .filter(({ countyfips }) => !parcels.has('27' + countyfips))
  .map(({ countyname, gac_open_approval: approved }) => countyname + ' (' + approved + ')');
console.log('\nNot in layer 0 (open approval): ' + absent.join(', '));

console.log('\n| Code | South | North | West | East |');
console.log('|---|---:|---:|---:|---:|');
for (const code of enabled) {
  const { extent } = await call('/0/query', {
    where: "co_code = '" + code + "'",
    returnExtentOnly: 'true',
    outSR: '4326',
  });
  const r = (value) => value.toFixed(4);
  console.log(
    '| ' +
      [code, r(extent.ymin), r(extent.ymax), r(extent.xmin), r(extent.xmax)].join(' | ') +
      ' |',
  );
}
