import { expect, test } from 'vitest';
import { landLookup } from '../../src/land/lookup.ts';
import { minnesotaParcels } from '../../src/land/minnesota-parcels.ts';
import { isPublicBody } from '../../src/land/minnesota-public-bodies.ts';
import { recordingLogger } from '../logs.ts';
import { LANDMARKS } from './landmarks.ts';
import { fetchFrom, replay } from './replay.ts';

const SERVICE = 'https://arcgis.metc.state.mn.us/data1/rest/services/parcels/Parcels/FeatureServer';

const at = (fetcher: typeof fetch, place: keyof typeof LANDMARKS) =>
  minnesotaParcels(fetcher).lookup(LANDMARKS[place], AbortSignal.timeout(5000));

/** The numbers of the layers in the URLs asked. */
const layers = (asked: string[]) =>
  [...new Set(asked.map((url) => Number(/FeatureServer\/(\d+)/.exec(url)?.[1])))].sort();

// owners as issue #19 lists them, found there without this code
test.each([
  ['minnehaha', 'Hennepin', 'CITY OF MPLS PARK BOARD', '2026-10-19'],
  ['lebanonHills', 'Dakota', 'County Of Dakota', '2026-10-01'],
  ['minnesotaCapitol', 'Ramsey', 'STATE OF MN PM', '2026-09-25'],
] as const)('the owner at %s in %s County', async (place, county, owner, date) => {
  const { records, attribution } = await at(await replay(), place);
  expect(records).toEqual([
    {
      kind: 'parcel',
      parcelId: expect.stringMatching(/^\d{12,13}$/),
      county,
      owner: { names: [owner], public: true },
      date,
    },
  ]);
  expect(attribution).toContain('Dakota County disclaimer');
});

test('all neighbours are asked near a county line, and only one county far from it', async () => {
  const near: string[] = [];
  // the oldest date of the three layers, not Hennepin's
  expect((await at(await replay(near), 'minnehaha')).date).toBe('2026-09-25');
  expect(layers(near)).toEqual([2, 3, 4]);

  const far: string[] = [];
  await at(await replay(far), 'minnesotaCapitol');
  expect(layers(far)).toEqual([4]);
});

test('a lake that is no parcel, and a county that is not enabled, have no records', async () => {
  const asked: string[] = [];
  const fetcher = await replay(asked);
  expect((await at(fetcher, 'lakeHarriet')).records).toEqual([]);
  expect((await at(fetcher, 'bunkerHills')).records).toEqual([]);
  expect(layers(asked)).toEqual([2, 3]);
});

test('nothing but the query operation of the three layers is used', async () => {
  const asked: string[] = [];
  const fetcher = await replay(asked);
  for (const place of ['minnehaha', 'lebanonHills', 'minnesotaCapitol'] as const) {
    await at(fetcher, place);
  }
  expect(new Set(asked)).toEqual(new Set([2, 3, 4].map((layer) => `${SERVICE}/${layer}/query`)));
});

test.each(['records', 'date'])('a neighbour without %s fails the whole source', async (missing) => {
  const good = await replay();
  const broken = await fetchFrom((_request, response) => response.writeHead(503).end());
  const fetcher: typeof fetch = (input, init) => {
    const isDate = String(init?.body).includes('outStatistics');
    const breaks = String(input).includes('/4/') && isDate === (missing === 'date');
    return (breaks ? broken : good)(input, init);
  };
  const { log } = recordingLogger();
  // Hennepin and Dakota answer, and Hennepin has the owner
  const results = await landLookup([minnesotaParcels(fetcher)], log)(LANDMARKS.minnehaha);
  expect(results).toEqual([{ id: 'mn-metro-parcels', name: expect.any(String), status: 'failed' }]);
});

const parcel = {
  COUNTY_PIN: '1',
  OWNER_NAME: 'STATE OF MN',
  OWNER_MORE: null,
  CO_NAME: 'Ramsey',
  CTU_NAME: 'Saint Paul',
  EXP_DATE: 1790294400000,
};

/** One layer that answers with these parcels, asked at the State Capitol. */
async function read(changes: object[], latest: unknown = 0) {
  const fetcher = await fetchFrom(async (request, response) => {
    let form = '';
    for await (const chunk of request) form += chunk;
    const features = form.includes('outStatistics')
      ? [{ attributes: { latest } }]
      : changes.map((change) => ({ attributes: { ...parcel, ...change } }));
    response.end(JSON.stringify({ fields: [], features }));
  });
  return (await at(fetcher, 'minnesotaCapitol')).records;
}

test('null, blank and padded values are absent or trimmed', async () => {
  const records = await read([
    { COUNTY_PIN: null, OWNER_NAME: null, CTU_NAME: '', EXP_DATE: null },
    { COUNTY_PIN: ' ', OWNER_NAME: '  ', OWNER_MORE: '', CO_NAME: '' },
    { OWNER_NAME: ' TOWN OF WHITE BEAR  MINNESOTA ' },
  ]);
  expect(records).toStrictEqual([
    { kind: 'parcel', county: 'Ramsey' },
    { kind: 'parcel', date: '2026-09-25' },
    {
      kind: 'parcel',
      parcelId: '1',
      county: 'Ramsey',
      owner: { names: ['TOWN OF WHITE BEAR MINNESOTA'] },
      date: '2026-09-25',
    },
  ]);
});

test('a second owner is kept, and it must be public too', async () => {
  const records = await read([
    { OWNER_MORE: 'COUNTY OF RAMSEY' },
    { OWNER_MORE: 'EXAMPLE LLC' },
    { OWNER_NAME: 'EXAMPLE LLC' },
  ]);
  expect(records.map(({ owner }) => owner)).toEqual([
    { names: ['STATE OF MN', 'COUNTY OF RAMSEY'], public: true },
    { names: ['STATE OF MN', 'EXAMPLE LLC'] },
    { names: ['EXAMPLE LLC'] },
  ]);
});

test('mailing details in the owner fields are left out', async () => {
  const records = await read([
    { OWNER_NAME: 'EXAMPLE LLC C/O EXAMPLE AGENT', OWNER_MORE: 'C/O EXAMPLE AGENT' },
    { OWNER_NAME: 'EXAMPLE LLC ATTN: TAX DEPT', OWNER_MORE: '100 EXAMPLE ST' },
    { OWNER_NAME: '3 EXAMPLE LLC', OWNER_MORE: 'P.O. BOX 1' },
  ]);
  expect(records.map(({ owner }) => owner?.names)).toEqual([
    ['EXAMPLE LLC'],
    ['EXAMPLE LLC'],
    ['3 EXAMPLE LLC'],
  ]);
});

test('a layer without an export date fails', async () => {
  await expect(read([{}], null)).rejects.toThrow('no date');
});

// spellings that the three layers held on 2026-12-24
test.each([
  ['STATE OF MINNESOTA'],
  ['State Of Mn - Dnr'],
  ['State Of Mn – Dot'],
  ['UNITED STATES OF AMERICA'],
  ['COUNTY OF HENNEPIN'],
  ['RAMSEY COUNTY PARKS AND REC'],
  ['CITY OF MPLS PK BD'],
  ['MPLS PARK & RECREATION BOARD'],
  ['MET AIRPORTS COMM'],
  ['Independent School District No 196'],
  ['CITY OF MPLS', 'Minneapolis'],
  ['City Of West St Paul', 'West Saint Paul'],
  ['TOWN OF WHITE BEAR', 'White Bear Township'],
  ['Empire Township', 'Empire'],
])('%s is a public body', (owner, municipality?: string) => {
  expect(isPublicBody(owner, municipality)).toBe(true);
});

test.each([
  ['CITY OF LAKES COMM LAND TRST', 'Minneapolis'],
  ['CITY OF VIRGINIA LLC', 'Minneapolis'],
  ['CITY OF PLYMOUTH ET AL', 'Plymouth'],
  ['CITY OF RECONCILIATION INC', 'Saint Paul'],
  ['DAKOTA COUNTY LUMBER CO', 'Bloomington'],
  ['HAMLINE UNIVERSITY OF MINNESOTA', 'Saint Paul'],
  // public, but not surely so by the rule: the flag may be missing, never wrong
  ['CSP COMO PARK PR33063', 'Saint Paul'],
  ['CITY OF ANOKA', 'Champlin'],
  ['CITY OF ', ''],
])('%s is not called public', (owner, municipality) => {
  expect(isPublicBody(owner, municipality)).toBe(false);
});
