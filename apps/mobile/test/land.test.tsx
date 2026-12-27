import type { LandRecord, SourceResult } from '@mkfa/core/land';
import { act, render, renderHook, screen } from '@testing-library/react-native';
import geodesic from 'geographiclib-geodesic';
import { circle } from '../src/geo';
import { describeCategory, headline as headlineOf } from '../src/land/describe';
import { LandPanel } from '../src/land/LandPanel';
import {
  changeFor,
  outlinesOf,
  project,
  viewFor,
  viewOf,
  type Pixel,
} from '../src/land/parcelView';
import { useLandLookup, type Answer } from '../src/land/useLandLookup';
import recordings from '../../../server/test/land/recordings/pad-us.json';
import parcelsAt from '../../../server/test/land/recordings/wi-parcels.json';

const source = { id: 'pad-us', name: 'PAD-US', date: '2025-06-04', attribution: 'USGS' };
const match = (...records: Omit<LandRecord, 'kind'>[]): SourceResult => ({
  ...source,
  status: 'match',
  records: records.map((record) => ({ kind: 'protected-area', ...record })),
});
const headline = (...answers: Answer[]) => headlineOf(answers);
const county = { ...source, id: 'wi-parcels', name: 'Parcels' };
const parcel = (...owners: LandRecord['owner'][]): SourceResult => ({
  ...county,
  status: 'match',
  records: owners.map((owner) => ({ kind: 'parcel', ...(owner && { owner }) })),
});
const unknown: SourceResult = { ...source, status: 'unknown' };
const failed: SourceResult = { id: 'pad-us', name: 'PAD-US', status: 'failed' };
const asking: Answer = { id: 'pad-us', name: 'PAD-US', status: 'asking' };
const PUBLIC = 'Public land, according to PAD-US.';

/** The names that the service gives to the codes of a field. */
function names(field: string): string[] {
  for (const { response } of recordings) {
    const found = 'fields' in response && response.fields?.find(({ name }) => name === field);
    if (found) return found.domain?.codedValues.map(({ name }) => name) ?? [];
  }
  throw new Error(`no ${field}`);
}

test('only land that a government body owns outright is called public', () => {
  const types = names('Own_Type').filter(
    (type) => headline(match({ category: 'Fee', owner: { type } })) === PUBLIC,
  );
  expect(types).toEqual([
    'Federal',
    'State',
    'Regional Agency Special District',
    'Local Government',
    'Territorial',
  ]);
  const categories = names('Category').filter(
    (category) => headline(match({ category, owner: { type: 'State' } })) === PUBLIC,
  );
  expect(categories).toEqual(['Fee']);
});

test('the manager counts only where the owner is not known', () => {
  const manager = { type: 'State' };
  expect(headline(match({ category: 'Fee', manager }))).toBe(PUBLIC);
  expect(headline(match({ category: 'Fee', manager, owner: { type: 'Private' } }))).toMatch(
    /can be private/,
  );
});

test('one public area among several is enough', () => {
  const easement = { category: 'Easement', owner: { type: 'Private' } };
  const park = { category: 'Fee', owner: { type: 'State' } };
  expect(headline(match(easement, park))).toBe(PUBLIC);
});

test('every category that can lie over private land says so', () => {
  const silent = names('Category').filter((name) => !/private/.test(describeCategory(name)));
  expect(silent).toEqual(['Fee', 'Unknown', 'Marine Area']);
  // The adapter leaves "Unknown" out.
  expect(describeCategory(undefined)).toMatch(/private/);
});

test('unknown and failed are neither private nor each other', () => {
  expect(headline(unknown)).toMatch(/^Unknown.*public or private/);
  expect(headline(failed)).toMatch(/failed/);
  expect(headline(failed)).not.toMatch(/unknown|private/i);
  expect(headline()).toMatch(/^Unknown.*only the United States/);
  expect(headline({ ...county, status: 'unknown' }, unknown)).toBe(
    'Unknown: the county parcel data and PAD-US have no entry for this place. The land can be public or private.',
  );
  expect(headline({ ...county, status: 'unknown' }, failed)).toBe(
    'No answer for this place: the lookup in PAD-US failed.',
  );
  const metro: SourceResult = { ...county, id: 'mn-metro-parcels', status: 'unknown' };
  const statewide: SourceResult = { ...county, id: 'mn-statewide-parcels', status: 'unknown' };
  expect(headline(metro, statewide)).toBe(
    'Unknown: the county parcel data has no entry for this place. The land can be public or private.',
  );
});

test('a public owner in the parcel data is enough, whatever PAD-US says', () => {
  const state = parcel({ names: ['STATE OF WISCONSIN'], public: true });
  const byParcel = 'Public land, according to the county parcel data.';
  for (const other of [unknown, failed, asking]) expect(headline(state, other)).toBe(byParcel);
  const park = match({ category: 'Fee', owner: { type: 'State' } });
  expect(headline(state, park)).toBe(
    'Public land, according to PAD-US and the county parcel data.',
  );
  expect(headline(parcel({ names: ['EXAMPLE LLC'] }), park)).toBe(PUBLIC);
});

test('any other owner is named, and nothing more is claimed', () => {
  const said = (...owners: string[][]) =>
    headline(parcel(...owners.map((names) => ({ names }))), unknown);
  const by = 'according to the county parcel data.';
  expect(said(['EXAMPLE LLC'])).toBe(`Owned by EXAMPLE LLC, ${by}`);
  expect(said(['EXAMPLE A', 'EXAMPLE B'], ['EXAMPLE A'])).toBe(
    `Owned by EXAMPLE A and EXAMPLE B, ${by}`,
  );
  expect(said(['A'], ['B'], ['C'], ['D'])).toBe(`Owned by A and 3 others, ${by}`);
  const mixed = parcel({ names: ['DANE COUNTY'], public: true }, { names: ['EXAMPLE LLC'] });
  expect(headline(mixed, unknown)).toMatch(/^Owned by DANE COUNTY and EXAMPLE LLC/);
  expect(headline(parcel(undefined), unknown)).toMatch(/names no owner/);
});

test('a withheld owner is said to be withheld, never unknown or private', async () => {
  const withheld = 'The county does not publish the name of the owner of this parcel.';
  expect(headline(parcel({ withheld: true }), unknown)).toBe(withheld);
  expect(headline(parcel(undefined, { withheld: true }), unknown)).toBe(withheld);
  // a name that is given comes first
  expect(headline(parcel({ withheld: true }, { names: ['EXAMPLE LLC'] }), unknown)).toMatch(
    /^Owned by EXAMPLE LLC,/,
  );
  const answers = [parcel({ withheld: true }, { names: ['EXAMPLE A'], withheld: true }, undefined)];
  await render(<LandPanel land={{ status: 'asked', answers }} retry={() => undefined} />);
  expect(screen.getByText('Owner: not published by the county')).toBeTruthy();
  expect(
    screen.getByText('Owners: EXAMPLE A; another name not published by the county'),
  ).toBeTruthy();
  expect(screen.getByText('Owner: not known')).toBeTruthy();
});

test('while a source is asked, the others are shown and nothing is unknown yet', async () => {
  expect(headline({ ...county, status: 'unknown' }, asking)).toMatch(/^Asking/);
  const answers = [parcel({ names: ['EXAMPLE A', 'EXAMPLE B'] }), asking];
  await render(<LandPanel land={{ status: 'asked', answers }} retry={() => undefined} />);
  expect(screen.getByText(/^Owned by EXAMPLE A and EXAMPLE B/)).toBeTruthy();
  expect(screen.getByText('Owners: EXAMPLE A; EXAMPLE B')).toBeTruthy();
  expect(screen.getByText('Asking PAD-US…')).toBeTruthy();
  expect(screen.queryByText('Try again')).toBeNull();
});

const landmark = { lat: 43.0747, lon: -89.3842 };
test.each([
  ['PAD-US is silent', 'services.arcgis.com', 'match', 'asking'],
  ['the parcel service is silent', 'services3.arcgis.com', 'asking', 'unknown'],
])('%s: the other source is shown at once', async (_name, silent, parcels, padUs) => {
  // Another metre each time, because answers are kept.
  landmark.lat += 0.00001;
  let hangUp: (error: Error) => void = () => undefined;
  const fetcher = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    const all: { url: string; form: string; response: unknown }[] = [...recordings, ...parcelsAt];
    const query = url.endsWith('/query');
    if (query && url.includes(`//${silent}/`)) {
      return new Promise<Response>((_resolve, reject) => (hangUp = reject));
    }
    const found = all.find(
      (one) => one.url === url && (!query || one.form.includes(encodeURIComponent('-89.3842'))),
    );
    return new Response(JSON.stringify(found?.response));
  });
  const { result } = await renderHook(() => useLandLookup());
  await act(async () => {
    result.current.ask(landmark);
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  const { land } = result.current;
  expect(land.status === 'asked' && land.answers.map(({ id, status }) => [id, status])).toEqual([
    ['wi-parcels', parcels],
    ['pad-us', padUs],
  ]);
  // The silent source fails in the end, and says so.
  await act(async () => {
    hangUp(new Error('gone'));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(result.current.land).toMatchObject({
    answers: expect.arrayContaining([expect.objectContaining({ status: 'failed' })]),
  });
  fetcher.mockRestore();
});

test('the panel shows each area, the source with its date, and that boundaries are approximate', async () => {
  const result = match(
    {
      name: 'Example Easement',
      category: 'Easement',
      manager: { type: 'Non-Governmental Organization', names: ['Example Trust'] },
      owner: { type: 'Private' },
    },
    { category: 'Approved, Proclamation or Extent Boundary' },
  );
  await render(<LandPanel land={{ status: 'asked', answers: [result] }} retry={() => undefined} />);
  for (const part of [
    /can be private\.$/,
    'Example Easement',
    'Manager: Example Trust (Non-Governmental Organization)',
    /^Category: Easement: .*private/,
    'Area without a name',
    /^Category: Proclamation or planning boundary: .*private/,
    /^Boundaries are approximate/,
    'Source: PAD-US, data of 2025-06-04. USGS',
  ]) {
    expect(screen.getAllByText(part).length).toBeGreaterThan(0);
  }
  expect(screen.getAllByText('Public access: not known')).toHaveLength(2);
});

test('parcels on top of each other with the same outline are drawn once', () => {
  const outline = (lon: number) =>
    [
      [
        [
          [lon, 0],
          [lon, 1],
          [1, 1],
          [lon, 0],
        ],
      ],
    ] as const;
  const units = [outline(0), outline(0), undefined, outline(0.5)].map((shape) => ({
    kind: 'parcel' as const,
    ...(shape && { outline: shape }),
  }));
  const answers = [asking, { ...county, status: 'match' as const, records: units }];
  expect(outlinesOf({ status: 'asked', answers })).toEqual([outline(0), outline(0.5)]);
  expect(outlinesOf({ status: 'none' })).toEqual([]);
});

test('the map keeps its view while the parcel can be seen on it', () => {
  const size = { width: 400, height: 200 };
  const place = { x: 200, y: 100 };
  const box = (left: number, top: number, right: number, bottom: number): Pixel[] => [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
    { x: left, y: top },
  ];
  expect(changeFor([box(150, 50, 250, 150)], place, size)).toBe('none');
  // Much larger than the map, but one side is on it.
  expect(changeFor([box(150, -5000, 9000, 5000)], place, size)).toBe('none');
  expect(changeFor([box(190, 95, 210, 105)], place, size)).toBe('closer');
  // The nearest side is 800 pixels below the middle, eight times as far as the edge of the map.
  expect(changeFor([box(-5000, -5000, 5000, 900)], place, size)).toEqual({
    zoomOut: expect.closeTo(Math.log2(8 / 0.8), 5),
  });
  // A hole is a boundary too.
  expect(changeFor([box(-5000, -5000, 5000, 5000), box(220, 90, 260, 120)], place, size)).toBe(
    'none',
  );
});

test.each([
  [-89.745, 43.418, 128.36266666666666, 187.3183914840104],
  [-93.1022, 44.9551, 123.58798222222222, 184.26949207842125],
  [-87.7, 42.4, 131.2711111111111, 189.29518434255215],
])('%d, %d is drawn where MapLibre draws it', (lon, lat, x, y) => {
  // 512 times MercatorCoordinate.fromLngLat of maplibre-gl 6.23.1.
  expect(project({ lat, lon }, 0).x).toBeCloseTo(x, 9);
  expect(project({ lat, lon }, 0).y).toBeCloseTo(y, 9);
  expect(project({ lat, lon }, 3).x).toBeCloseTo(8 * x, 8);
});

test('a view holds the box with its margin, and is no closer than allowed', () => {
  const size = { width: 360, height: 380 };
  const [west, south, east, north] = [-89.76, 43.41, -89.73, 43.42];
  const view = viewOf([west, south, east, north], size, 24, 18);
  const [low, high] = [
    project({ lat: south, lon: west }, view.zoom),
    project({ lat: north, lon: east }, view.zoom),
  ];
  const middle = project(view, view.zoom);
  expect(high.x - low.x).toBeCloseTo(360 - 2 * 24, 5);
  expect(low.y - high.y).toBeLessThan(380 - 2 * 24);
  expect(middle.x).toBeCloseTo((low.x + high.x) / 2, 5);
  expect(middle.y).toBeCloseTo((low.y + high.y) / 2, 5);
  expect(viewOf([west, south, west, south], size, 24, 18).zoom).toBe(18);
});

test('the map goes out until the nearest boundary is on it', () => {
  const size = { width: 400, height: 400 };
  const place = { lat: 43.418, lon: -89.745 };
  const ring = [
    [-89.8, 43.3],
    [-89.8, 43.5],
    [-89.7, 43.5],
    [-89.7, 43.3],
    [-89.8, 43.3],
  ] as const;
  const next = viewFor([[[ring]]], place, [], { ...place, zoom: 15 }, size);
  expect(next).toMatchObject(place);
  // The eastern side is the nearest one, and comes to 0.8 of the way to the edge.
  const zoom = next?.zoom ?? NaN;
  expect(project({ ...place, lon: -89.7 }, zoom).x - project(place, zoom).x).toBeCloseTo(160, 5);
  expect(viewFor([[[ring]]], place, [], { ...place, zoom }, size)).toBeUndefined();
});

test('the circle has the radius that GeographicLib measures, within 1 %', () => {
  const centre = { lat: 43.418, lon: -89.745 };
  const [ring = []] = circle(centre, 5000).coordinates;
  expect(ring[0]).toEqual(ring.at(-1));
  for (const [lon = 0, lat = 0] of ring) {
    const { s12 = 0 } = geodesic.Geodesic.WGS84.Inverse(centre.lat, centre.lon, lat, lon);
    expect(Math.abs(s12 / 5000 - 1)).toBeLessThan(0.01);
  }
});
