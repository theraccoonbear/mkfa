import { minnesotaStatewideParcels } from '@mkfa/core/land';
import { expect, test } from 'vitest';
import { isStatewidePublicBody } from '../../../packages/core/src/land/minnesota-statewide-public-bodies.ts';
import { LANDMARKS } from './landmarks.ts';
import { fetchFrom, replay } from './replay.ts';

const SERVICE =
  'https://enterprise.gisdata.mn.gov/aghost/rest/services/us_mn_state_mngeo/plan_parcels_open/FeatureServer';

const at = (fetcher: typeof fetch, place: keyof typeof LANDMARKS) =>
  minnesotaStatewideParcels(fetcher).lookup(LANDMARKS[place], AbortSignal.timeout(5000));

// owners, parcel numbers and acquisition dates as direct queries of layers 0 and 1 gave them on
// 2026-12-27, without this code
test.each([
  ['olmstedGovernmentCenter', '640211053100', 'Olmsted County'],
  ['rochesterLibrary', '743544017871', 'City of Rochester'],
] as const)('the owner at %s in Rochester', async (place, parcelId, owner) => {
  const { records, date, attribution } = await at(await replay(), place);
  expect(records).toEqual([
    {
      kind: 'parcel',
      parcelId,
      county: 'Olmsted',
      owner: { names: [owner], public: true },
      date: '2026-10-27',
    },
  ]);
  expect(date).toBe('2026-10-27');
  expect(attribution).toContain('MnGeo disclaimer');
});

// Stearns leaves every owner empty; Hennepin is a metro county
test.each([
  ['stCloudState', '2026-09-08'],
  ['lakeRebecca', '2026-09-22'],
] as const)(
  'the parcel at %s, in a county that is not enabled, is not an answer',
  async (place, date) => {
    const asked: string[] = [];
    // the date is that of the enabled county around, Sherburne and Wright
    expect(await at(await replay(asked), place)).toMatchObject({ records: [], date });
    expect(asked).toContain(`${SERVICE}/0/query`);
  },
);

test('the source covers enabled counties only, roughly', () => {
  const source = minnesotaStatewideParcels(fetch);
  expect(source.covers(LANDMARKS.olmstedGovernmentCenter)).toBe(true);
  for (const place of ['itascaHeadwaters', 'bunkerHills', 'minnehaha', 'capitol'] as const) {
    expect(source.covers(LANDMARKS[place])).toBe(false);
  }
});

test('nothing but the query operation of the two layers is used', async () => {
  const asked: string[] = [];
  const fetcher = await replay(asked);
  await at(fetcher, 'olmstedGovernmentCenter');
  await at(fetcher, 'rochesterLibrary');
  expect(new Set(asked)).toEqual(new Set([0, 1].map((layer) => `${SERVICE}/${layer}/query`)));
});

const parcel = {
  county_pin: '1',
  owner_name: 'Olmsted County',
  owner_more: null,
  co_code: '27109',
  co_name: 'Olmsted',
  ctu_name: null,
  postcomm: 'Rochester',
  exp_date: null,
};
const counties = [
  { countyfips: '109', acqdate: 1793059200000 },
  { countyfips: '145', acqdate: 1792022400000 },
];

/** A service with these parcels and counties, asked in Rochester. */
async function read(changes: object[], rows: object[] = counties) {
  const fetcher = await fetchFrom((request, response) => {
    const isCounties = String(request.headers['x-meant-for']).endsWith('/1/query');
    const features = isCounties
      ? rows.map((attributes) => ({ attributes }))
      : changes.map((change) => ({ attributes: { ...parcel, ...change } }));
    response.end(JSON.stringify({ fields: [], features }));
  });
  return at(fetcher, 'olmstedGovernmentCenter');
}

const owners = async (...changes: object[]) =>
  (await read(changes)).records.map(({ owner }) => owner);

test('parcels of the metro counties and of counties with empty owner fields are left out', async () => {
  const metro = ['27003', '27019', '27037', '27053', '27123', '27139', '27163'];
  const empty = ['27145', '27029', '27061', '27131'];
  const { records } = await read([...metro, ...empty, '27109'].map((co_code) => ({ co_code })));
  expect(records).toEqual([expect.objectContaining({ county: 'Olmsted' })]);
});

test('null, blank, padded and unknown values are absent or trimmed', async () => {
  const { records } = await read([
    { county_pin: null, owner_name: null, co_name: null },
    { county_pin: ' ', owner_name: ' Unknown ', postcomm: '' },
    { owner_name: 'Unknown Owner', owner_more: 'Owner Unknown' },
    { owner_name: ' City of  Rochester ' },
  ]);
  expect(records).toStrictEqual([
    { kind: 'parcel', date: '2026-10-27' },
    { kind: 'parcel', county: 'Olmsted', date: '2026-10-27' },
    { kind: 'parcel', parcelId: '1', county: 'Olmsted', date: '2026-10-27' },
    {
      kind: 'parcel',
      parcelId: '1',
      county: 'Olmsted',
      owner: { names: ['City of Rochester'], public: true },
      date: '2026-10-27',
    },
  ]);
});

test('joined lines and the second field are further owners; mailing details are left out', async () => {
  expect(
    await owners(
      { owner_name: 'Olmsted County | Example LLC' },
      { owner_name: 'United States of America | % Example Agent' },
      { owner_name: 'Example LLC | C/O Example Agent', owner_more: 'Attn: Tax Specialist' },
      { owner_name: 'Example LLC', owner_more: '207 Example St' },
      { owner_name: 'Olmsted County', owner_more: 'City of Rochester' },
    ),
  ).toEqual([
    { names: ['Olmsted County', 'Example LLC'] },
    { names: ['United States of America'], public: true },
    { names: ['Example LLC'] },
    { names: ['Example LLC'] },
    { names: ['Olmsted County', 'City of Rochester'], public: true },
  ]);
});

test('a whole value that says the owner is not known is not a name', async () => {
  expect(
    await owners(
      { owner_name: 'Unknown, No Patent of Record' },
      { owner_name: ' UNKNOWN HEIRS | SEE NOTES ' },
      { owner_name: 'Unknown, No Patent of Record', owner_more: 'Example LLC' },
      { owner_name: 'Unknown Heirs of Example Person' },
      { owner_name: 'Example LLC | Unknown, No Patent of Record' },
    ),
  ).toEqual([
    undefined,
    undefined,
    { names: ['Example LLC'] },
    { names: ['Unknown Heirs of Example Person'] },
    { names: ['Example LLC'] },
  ]);
});

test('the export date of a parcel comes before the day the county was acquired', async () => {
  const { records } = await read([{ exp_date: 1790294400000 }]);
  expect(records[0]?.date).toBe('2026-09-25');
});

test.each([
  ['without a date', [{ countyfips: '109', acqdate: null }]],
  ['without the county', [{ countyfips: '145', acqdate: 1792022400000 }]],
])('a list of counties %s fails', async (_name, rows) => {
  await expect(read([{}], rows)).rejects.toThrow('no date');
});

// spellings that the enabled counties held on 2026-12-27
test.each([
  ['Usa', {}],
  ['U S Fish & Wildlife Service', {}],
  ['Us Fish & Wildlife Service', {}],
  ['Minnesota, State of', {}],
  ['State of Minnesota - Dept of Natural Resources', {}],
  ['State of Mn - Mndot', {}],
  ['Minnesota Dept of Natural Resources', {}],
  ['Ind School District 564', {}],
  ['Regents of University of Minnesota', {}],
  ['Aitkin County', { county: 'Aitkin' }],
  ['County of Cass', { county: 'Cass' }],
  ['St Louis County', { county: 'St. Louis' }],
  ['City of Rochester', { municipality: 'Rochester' }],
  ['Crookston City', { municipality: 'City of Crookston' }],
  ['Winona City', { municipality: 'Winona City' }],
])('%s is a public body', (owner, place) => {
  expect(isStatewidePublicBody(owner, place)).toBe(true);
});

test.each([
  ['Usa in Trust For Leech Lake Band', {}],
  ['Becker County Tax Forfeited', { county: 'Becker' }],
  ['Aitkin County', { county: 'Cass' }],
  ['City of Duluth', {}],
  ['City of Aitkin', { municipality: 'Rochester' }],
  ['Rochester City Lines Llc', { municipality: 'Rochester' }],
  ['County of ', { county: '' }],
  ['City of ', { municipality: '' }],
])('%s is not called public', (owner, place) => {
  expect(isStatewidePublicBody(owner, place)).toBe(false);
});
