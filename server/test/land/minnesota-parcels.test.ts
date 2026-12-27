import { minnesotaParcels } from '@mkfa/core/land';
import { expect, test } from 'vitest';
import { isPublicBody } from '../../../packages/core/src/land/minnesota-public-bodies.ts';
import { landLookup } from '../../src/land/lookup.ts';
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

// owners, parcel numbers and export dates as the service answered a direct query on 2026-12-27
test.each([
  ['bunkerHills', 'Anoka', '363224230001', 'ANOKA COUNTY OF', '2026-09-30'],
  ['murphyHanrehan', 'Scott', '049040010', 'THREE RIVERS PARK DISTRICT', '2026-10-01'],
  ['lakeElmoPark', 'Washington', '2302921210001', 'WASHINGTON COUNTY', '2026-10-01'],
] as const)('the owner at %s in %s County', async (place, county, parcelId, owner, date) => {
  const { records, attribution } = await at(await replay(), place);
  expect(records).toEqual([
    { kind: 'parcel', parcelId, county, owner: { names: [owner], public: true }, date },
  ]);
  expect(attribution).toContain('Anoka, Carver, Dakota, Hennepin, Ramsey, Scott and Washington');
});

test('Carver County gives parcels without owners', async () => {
  const asked: string[] = [];
  // the layer leaves OWNER_NAME blank on every parcel
  expect((await at(await replay(asked), 'lakeMinnewashta')).records).toEqual([
    { kind: 'parcel', parcelId: '250041300', county: 'Carver', date: '2026-10-02' },
  ]);
  // Hennepin's area reaches over the county line, and Hennepin has no parcel there
  expect(layers(asked)).toEqual([1, 3]);
});

test('each new county is asked with its neighbours only near a county line', async () => {
  const cases = [
    ['bunkerHills', [0, 3], '2026-09-30'],
    ['murphyHanrehan', [5], '2026-10-01'],
    ['lakeElmoPark', [6], '2026-10-01'],
  ] as const;
  for (const [place, expected, date] of cases) {
    const asked: string[] = [];
    expect((await at(await replay(asked), place)).date).toBe(date);
    expect(layers(asked)).toEqual(expected);
  }
});

test('a lake that is no parcel, and Wisconsin in the area of a layer, have no records', async () => {
  const asked: string[] = [];
  const fetcher = await replay(asked);
  expect((await at(fetcher, 'lakeHarriet')).records).toEqual([]);
  expect((await at(fetcher, 'hudsonLakefront')).records).toEqual([]);
  expect(layers(asked)).toEqual([2, 3, 6]);
});

test('nothing but the query operation of the seven layers is used', async () => {
  const asked: string[] = [];
  const fetcher = await replay(asked);
  const places = [
    'minnehaha',
    'lebanonHills',
    'minnesotaCapitol',
    'bunkerHills',
    'lakeMinnewashta',
    'murphyHanrehan',
    'lakeElmoPark',
  ] as const;
  for (const place of places) {
    await at(fetcher, place);
  }
  expect(new Set(asked)).toEqual(
    new Set([0, 1, 2, 3, 4, 5, 6].map((layer) => `${SERVICE}/${layer}/query`)),
  );
});

test.each([
  ['records', 'minnehaha', 4],
  ['date', 'minnehaha', 4],
  ['records', 'bunkerHills', 3],
  ['date', 'lakeMinnewashta', 3],
] as const)(
  'a neighbour without %s at %s fails the whole source',
  async (missing, place, layer) => {
    const good = await replay();
    const broken = await fetchFrom((_request, response) => response.writeHead(503).end());
    const fetcher: typeof fetch = (input, init) => {
      const isDate = String(init?.body).includes('outStatistics');
      const breaks = String(input).includes(`/${layer}/`) && isDate === (missing === 'date');
      return (breaks ? broken : good)(input, init);
    };
    const { log } = recordingLogger();
    // the other layers answer, and one of them has the parcel
    const results = await landLookup([minnesotaParcels(fetcher)], log)(LANDMARKS[place]);
    expect(results).toEqual([
      { id: 'mn-metro-parcels', name: expect.any(String), status: 'failed' },
    ]);
  },
);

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

// spellings that the three layers held on 2026-12-24, and Anoka, Scott and Washington on 2026-12-27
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
  ['ANOKA COUNTY OF'],
  ['THE COUNTY OF ANOKA'],
  ['ANOKA COUNTY OF PARKS DEPT'],
  ['SCOTT COUNTY PARKS DEPARTMENT'],
  ['WASHINGTON COUNTY'],
  ['MN STATE OF DNR'],
  ['MINNESOTA STATE OF'],
  ['DNR MINNESOTA DEPT OF NATURAL RESOURCES'],
  ['STATE OF MN-DOT'],
  ['MINNESOTA UNIVERSITY OF'],
  ['US POSTAL SERVICE'],
  ['ISD 720'],
  ['IND SCHOOL DIST #833'],
  ['BLAINE CITY OF', 'Blaine'],
  ['ST FRANCIS CITY OF', 'Saint Francis'],
  ['BELLE PLAINE,CITY OF', 'Belle Plaine'],
  ['LINWOOD TOWNSHIP OF', 'Linwood Township'],
  ['CREDIT RIVER,TOWNSHIP OF', 'Credit River'],
  ['TOWNSHIP OF JACKSON', 'Jackson Township'],
  ['TOWN OF MAY', 'May Township'],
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
  ['BLAINE CITY OF', 'Spring Lake Park'],
  ['SCOTT COUNTY VENTURES LLC', 'Shakopee'],
  ['SCOTT COUNTY & TAXATION DEPT', 'Shakopee'],
  ['ISD 834 STILLWATER', 'Stillwater'],
  ['CITY OF ', ''],
])('%s is not called public', (owner, municipality) => {
  expect(isPublicBody(owner, municipality)).toBe(false);
});
