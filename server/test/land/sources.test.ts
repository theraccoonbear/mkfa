import { padUs, type LandSource } from '@mkfa/core/land';
import { expect, test } from 'vitest';
import { LAND_SOURCES } from '../../src/land/sources.ts';
import { wisconsinParcels } from '../../src/land/wisconsin-parcels.ts';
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
  expect(records).toMatchObject([{ kind: 'parcel', county, owner: { names: [owner] } }]);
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
  expect(sent).toHaveLength(2);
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
  CONAME: 'DANE',
  LOADDATE: '3/09/2026',
};
const parcels = (...changes: object[]) => ({
  fields: [],
  features: changes.map((change) => ({ attributes: { ...parcel, ...change } })),
});

test('redacted, blank and padded values are absent or trimmed', async () => {
  const answer = parcels(
    // the words for a redacted name are those of the V12 schema documentation
    { OWNERNME1: 'NOT AVAILABLE', OWNERNME2: 'NOT AVAILABLE', LOADDATE: '2/30/2026' },
    { OWNERNME1: ' ', OWNERNME2: '  COUNTY   OF DANE ', PARCELID: '', CONAME: null },
  );
  const { records } = await at(wisconsinParcels(await answering(answer)), 'capitol');
  expect(records).toStrictEqual([
    { kind: 'parcel', parcelId: '1', county: 'DANE' },
    { kind: 'parcel', owner: { names: ['COUNTY OF DANE'] }, date: '2026-03-09' },
  ]);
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
