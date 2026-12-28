import { minnesotaParcels, padUs, wisconsinParcels, type LandSource } from '@mkfa/core/land';
import { expect, test } from 'vitest';
import { LAND_SOURCES } from '../../src/land/sources.ts';
import { LANDMARKS, PLACES } from './landmarks.ts';
import { fetchFrom, replay } from './replay.ts';

const signal = () => AbortSignal.timeout(5000);
const at = (source: LandSource, place: keyof typeof LANDMARKS) =>
  source.lookup(LANDMARKS[place], signal());

test('PAD-US names the park, its owner and its manager', async () => {
  const answer = await at(padUs(await replay()), 'arches');
  expect(answer).toEqual({
    date: '2025-06-04',
    attribution: expect.stringMatching(/^U\.S\. Geological Survey .*PAD-US\) 4\.1: .*P96WBCHS$/),
    records: [
      {
        kind: 'protected-area',
        name: 'Arches National Park',
        category: 'Fee',
        designation: 'National Park',
        publicAccess: 'Open Access',
        owner: { type: 'Federal', names: ['National Park Service'] },
        manager: { type: 'Federal', names: ['National Park Service'] },
        date: '2022-01-01',
      },
    ],
  });
});

test('overlapping areas are all returned, and a designation has no owner', async () => {
  const { records } = await at(padUs(await replay()), 'maroonBells');
  expect(records.map(({ name, category, owner }) => [name, category, owner?.type])).toEqual([
    ['Maroon Bells-Snowmass Wilderness', 'Designation', undefined],
    ['White River National Forest', 'Fee', 'Federal'],
  ]);
  expect(records[0]).not.toHaveProperty('owner');
});

test.each([
  ['capitol', 'DANE', 'STATE OF WISCONSIN'],
  ['mudLake', 'COLUMBIA', 'STATE OF WISCONSIN CONSERVATION COMMISSION'],
  ['devilsLake', 'SAUK', 'WIS DEPT NATL RESOURCES'],
] as const)('Wisconsin names the owner at %s in %s County', async (place, county, owner) => {
  const { records, date, attribution } = await at(wisconsinParcels(await replay()), place);
  expect(records).toMatchObject([
    { kind: 'parcel', county, owner: { names: [owner], public: true } },
  ]);
  expect(date).toBe('2026-12-23');
  expect(attribution).toContain('Wisconsin Land Information Program');
});

test('a point that a source knows nothing about has no records', async () => {
  const fetcher = await replay();
  expect((await at(padUs(fetcher), 'capitol')).records).toEqual([]);
  expect((await at(wisconsinParcels(fetcher), 'effigyMounds')).records).toEqual([]);
});

test('every landmark lies where its source says it has data; a point abroad does not', () => {
  for (const [id, create] of Object.entries(LAND_SOURCES)) {
    const source = create(fetch);
    for (const place of PLACES[id] ?? []) expect(source.covers(LANDMARKS[place])).toBe(true);
    expect(source.covers({ lat: 47.05, lon: 8.31 })).toBe(false);
  }
});

test('the position goes in the body, not in the URL', async () => {
  const asked: string[] = [];
  await at(wisconsinParcels(await replay(asked)), 'capitol');
  expect(asked).toHaveLength(2);
  expect(asked.join()).not.toMatch(/43\.07|89\.38/);
});

test('a web page can ask: the requests need no permission that the service does not give', async () => {
  const good = await replay();
  const sent: Request[] = [];
  const fetcher: typeof fetch = (input, init) => {
    sent.push(new Request(input, init));
    return good(input, init);
  };
  await at(padUs(fetcher), 'arches');
  await at(wisconsinParcels(fetcher), 'capitol');
  await at(minnesotaParcels(fetcher), 'minnesotaCapitol');
  expect(sent).toHaveLength(6);
  for (const { method, headers } of sent) {
    expect(method).toBe('POST');
    expect([...headers]).toEqual([
      ['content-type', 'application/x-www-form-urlencoded;charset=UTF-8'],
    ]);
  }
});

test('an answer is read where responses have no stream', async () => {
  const good = await replay();
  const answers = async (...args: Parameters<typeof fetch>) => {
    const response = await good(...args);
    const { ok, status } = response;
    return { ok, status, body: undefined, text: () => response.text() } as unknown as Response;
  };
  expect((await at(padUs(answers), 'arches')).records).toHaveLength(1);
});

/** The layer's description, then `answer` to the query. */
const answering = (answer: unknown) =>
  fetchFrom(async (request, response) => {
    let form = '';
    for await (const chunk of request) form += chunk;
    const info = { copyrightText: 'Someone', editingInfo: { dataLastEditDate: 0 } };
    response.end(JSON.stringify(form === 'f=json' ? info : answer));
  });

const parcel = {
  PARCELID: '1',
  OWNERNME1: 'CITY',
  OWNERNME2: null,
  AUXCLASS: null,
  CONAME: 'DANE',
  PLACENAME: 'CITY OF MADISON',
  LOADDATE: '3/09/2026',
};
const parcels = (...changes: object[]) => ({
  fields: [],
  features: changes.map((change) => ({ attributes: { ...parcel, ...change } })),
});

test('blank and padded values are absent or trimmed, and a redacted name is withheld', async () => {
  const answer = parcels(
    // the words for a redacted name are those of the V12 schema documentation
    { OWNERNME1: 'NOT AVAILABLE', OWNERNME2: 'NOT AVAILABLE', LOADDATE: '2/30/2026' },
    { OWNERNME1: ' ', OWNERNME2: '  COUNTY   OF DANE ', PARCELID: '', CONAME: null },
    { OWNERNME1: ' ', OWNERNME2: null },
  );
  const { records } = await at(wisconsinParcels(await answering(answer)), 'capitol');
  expect(records).toStrictEqual([
    { kind: 'parcel', parcelId: '1', county: 'DANE', owner: { withheld: true } },
    { kind: 'parcel', owner: { names: ['COUNTY OF DANE'] }, date: '2026-03-09' },
    // blank is missing, not withheld
    { kind: 'parcel', parcelId: '1', county: 'DANE', date: '2026-03-09' },
  ]);
});

test('Kenosha County withholds the owner of its courthouse', async () => {
  const { records } = await at(wisconsinParcels(await replay()), 'kenoshaCourthouse');
  expect(records).toStrictEqual([
    {
      kind: 'parcel',
      parcelId: '12-223-31-405-100',
      county: 'KENOSHA',
      owner: { withheld: true },
      date: '2026-03-09',
    },
  ]);
});

test('beside a withheld name the others are kept, and the parcel is not called public', async () => {
  const answer = parcels(
    { OWNERNME1: 'STATE OF WISCONSIN', OWNERNME2: 'not available', AUXCLASS: 'X2' },
    { OWNERNME1: 'NOT AVAILABLE', OWNERNME2: 'DANE COUNTY' },
  );
  const { records } = await at(wisconsinParcels(await answering(answer)), 'capitol');
  expect(records.map(({ owner }) => owner)).toStrictEqual([
    { names: ['STATE OF WISCONSIN'], withheld: true },
    { names: ['DANE COUNTY'], withheld: true },
  ]);
});

// the placeholders that the service held on 2026-12-27 (#154); the names are made up
test.each([
  'UNKNOWN',
  'UNKNOWN OWNER',
  'OWNER UNKNOWN',
  'UNKNOWN OWNERSHIP',
  'UNKNOWN UNKNOWN',
  'UNKNOWN OWNER UNTILRESEARCHED',
  'NO OWNER NAME',
  ' Unknown   Owner ',
])('"%s" in an owner field is no name, and neither withheld nor public', async (placeholder) => {
  const answer = parcels(
    { OWNERNME1: placeholder },
    { OWNERNME1: null, OWNERNME2: placeholder },
    { OWNERNME1: placeholder, OWNERNME2: 'EXAMPLE, PAT' },
    { OWNERNME1: 'EXAMPLE, PAT', OWNERNME2: placeholder },
    { OWNERNME1: 'NOT AVAILABLE', OWNERNME2: placeholder },
  );
  const { records } = await at(wisconsinParcels(await answering(answer)), 'capitol');
  expect(records.map(({ owner }) => owner)).toStrictEqual([
    undefined,
    undefined,
    { names: ['EXAMPLE, PAT'] },
    { names: ['EXAMPLE, PAT'] },
    { withheld: true },
  ]);
});

test.each(['UNKNOWN RIVER OUTFITTERS LLC', 'PAT UNKNOWNSON', 'EXAMPLE, PAT & UNKNOWN HEIRS'])(
  '"%s" only contains the word and stays a name',
  async (name) => {
    const answer = parcels({ OWNERNME1: name });
    const { records } = await at(wisconsinParcels(await answering(answer)), 'capitol');
    expect(records.map(({ owner }) => owner)).toStrictEqual([{ names: [name] }]);
  },
);

/** Which of the parcels the adapter calls public. */
async function publicOnes(...changes: object[]) {
  const answer = parcels(...changes);
  const { records } = await at(wisconsinParcels(await answering(answer)), 'capitol');
  return records.map(({ owner }) => owner?.public ?? false);
}

// spellings and classes that the service held on 2026-12-25
test.each([
  ['UNITED STATES OF AMERICA', null],
  ['WISCONSIN, STATE OF', null],
  ['BOARD OF REGENTS OF THE UNIVERSITY OF WI SYSTEM', null],
  ['DANE COUNTY', null],
  ['DANE, COUNTY OF', 'X3'],
  ['DANE COUNTY PARKS', null],
  ['MADISON, CITY OF', 'X3'],
  ['CITY OF MADISON', 'X4'],
  ['WIS DEPT NATL RESOURCES', 'X2'],
  ['WI DNR', 'X3'],
  ['STATE OF WISCONSIN DEPARTMENT OF TRANSPORTATION - NC REGION', 'X2'],
  ['UNITED STATES OF AMERICA NATIONAL PARK SERVICE', 'X1'],
  ["U S GOV'T", 'X1'],
  ['DANE COUNTY HIGHWAY & TRANSPORTATION', 'X3'],
])('%s in class %s is public', async (OWNERNME1, AUXCLASS) => {
  expect(await publicOnes({ OWNERNME1, AUXCLASS })).toEqual([true]);
});

test.each([
  ['EXAMPLE LLC', 'X1'],
  ['EXAMPLE LLC', 'X2'],
  ['EXAMPLE LLC', 'X3'],
  ['EXAMPLE CONGREGATION', 'X4'],
  ['DANE COUNTY CREDIT UNION', null],
  ['DANE COUNTY STONE LLC', 'X3'],
  ['COLUMBIA COUNTY HISTORICAL SOCIETY INC', 'X3'],
  ['WISCONSIN POWER & LIGHT CO', 'X2'],
  ['U S A IN TRUST FOR HO-CHUNK NATION OF WISCONSIN', 'X1'],
  ['CITY OF REFUGE CHURCH INC', null],
  // public, but not surely so by the rule: the flag may be missing, never wrong
  ['WI DNR', null],
  ['MIDDLETON, CITY OF', 'X2'],
])('%s in class %s is not called public', async (OWNERNME1, AUXCLASS) => {
  expect(await publicOnes({ OWNERNME1, AUXCLASS })).toEqual([false]);
});

test('a second owner in Wisconsin must be public too, and no name is not public', async () => {
  const OWNERNME1 = 'STATE OF WISCONSIN';
  expect(
    await publicOnes(
      { OWNERNME1, OWNERNME2: 'DANE COUNTY' },
      { OWNERNME1, OWNERNME2: 'EXAMPLE LLC' },
      { OWNERNME1: null, AUXCLASS: 'X2' },
    ),
  ).toEqual([true, false, false]);
});

test.each([
  // both sent by the live services with HTTP 200 on 2026-12-24
  [
    'an error without a message',
    { error: { code: 400, message: '', details: ['Unable to perform query.'] } },
    'error 400',
  ],
  [
    'an error',
    { error: { code: 400, message: 'Cannot perform query. Invalid query parameters.' } },
    'error 400',
  ],
  ['an error next to an empty result', { error: null, features: [] }, 'error'],
  ['no features', {}, 'without records'],
  ['a list', [], 'an object'],
  ['a cut-off result', { ...parcels({}), exceededTransferLimit: true }, 'left records out'],
  ['a record without attributes', { fields: [], features: [{}] }, 'malformed'],
  ['a missing field', { fields: [], features: [{ attributes: {} }] }, 'PARCELID'],
  ['a field of another type', parcels({ OWNERNME1: { a: 1 } }), 'OWNERNME1'],
  ['too much data', parcels({ OWNERNME1: 'x'.repeat(600_000) }), 'too much data'],
])('%s is a failure, not an empty answer', async (_name, answer, message) => {
  await expect(at(wisconsinParcels(await answering(answer)), 'capitol')).rejects.toThrow(message);
});

test('an HTTP error, a redirect and a page that is not JSON are failures', async () => {
  const respond = async (status: number, body: string) =>
    wisconsinParcels(
      await fetchFrom((_request, response) =>
        response.writeHead(status, { location: 'http://127.0.0.1:1/' }).end(body),
      ),
    );
  await expect(at(await respond(503, '{"features":[]}'), 'capitol')).rejects.toThrow('503');
  await expect(at(await respond(302, ''), 'capitol')).rejects.toThrow();
  await expect(at(await respond(200, '<html>'), 'capitol')).rejects.toThrow('JSON');
});
