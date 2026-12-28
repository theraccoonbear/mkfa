import { minnesotaParcels, minnesotaStatewideParcels, wisconsinParcels } from '@mkfa/core/land';
import { expect, test } from 'vitest';
import { toOutline } from '../../../packages/core/src/land/outline.ts';
import { LANDMARKS } from './landmarks.ts';
import { fetchFrom, recorded, replay } from './replay.ts';

const signal = () => AbortSignal.timeout(5000);

type Line = [number, number][];
interface GeoJson {
  readonly features: readonly {
    readonly geometry:
      | { readonly type: 'Polygon'; readonly coordinates: Line[] }
      | { readonly type: 'MultiPolygon'; readonly coordinates: Line[][] };
  }[];
}

/** A ring as a set of sides, whatever its direction and first corner: GeoJSON turns them round. */
const ringKey = (ring: readonly (readonly number[])[]) =>
  ring
    .slice(1)
    .map((to, i) => [ring[i], to].map(String).sort().join(' '))
    .sort()
    .join();
const partKeys = (parts: readonly (readonly (readonly (readonly number[])[])[])[]) =>
  parts
    .map(([outer = [], ...holes]) => [ringKey(outer), ...holes.map(ringKey).sort()].join(' / '))
    .sort();

// the service sorts the rings itself when it is asked for GeoJSON
test.each([
  ['capitol', wisconsinParcels, 1, 0],
  ['devilsLakeBluff', wisconsinParcels, 2, 0],
  ['minnehaha', minnesotaParcels, 1, 0],
  ['minnesotaCapitol', minnesotaParcels, 1, 0],
  ['harrietIsland', minnesotaParcels, 7, 1],
  ['olmstedGovernmentCenter', minnesotaStatewideParcels, 1, 0],
] as const)(
  'the outline at %s has the parts and holes that the service gives',
  async (place, create, parts, holes) => {
    const point = LANDMARKS[place];
    const { records } = await create(await replay(), { outlines: true }).lookup(point, signal());
    const outline = records[0]?.outline ?? [];
    expect(outline).toHaveLength(parts);
    expect(outline.flatMap(([, ...inner]) => inner)).toHaveLength(holes);

    const geometry = JSON.stringify({ x: point.lon, y: point.lat });
    const [reference] = recorded
      .filter(({ form }) => {
        const asked = new URLSearchParams(form);
        return asked.get('f') === 'geojson' && asked.get('geometry') === geometry;
      })
      .flatMap(({ response }) => (response as GeoJson).features);
    if (!reference) throw new Error('not recorded');
    const { type, coordinates } = reference.geometry;
    expect(partKeys(outline)).toEqual(partKeys(type === 'Polygon' ? [coordinates] : coordinates));
  },
);

test('without being asked for, no outline is requested or given', async () => {
  const forms: string[] = [];
  const good = await replay();
  const fetcher: typeof fetch = (input, init) => {
    forms.push(String(init?.body));
    return good(input, init);
  };
  const { records } = await wisconsinParcels(fetcher).lookup(LANDMARKS.capitol, signal());
  expect(records[0]).not.toHaveProperty('outline');
  expect(forms.join()).not.toContain('returnGeometry=true');
});

const square = [
  [0, 0],
  [0, 1],
  [1, 1],
  [1, 0],
  [0, 0],
];
test.each([
  ['refused', { error: { code: 429, message: 'geometry quota exceeded' } }],
  ['too large', { features: [], filler: 'x'.repeat(600_000) }],
  ['cut off', { features: [], fields: [], exceededTransferLimit: true }],
])('an outline that is %s does not cost the owner', async (_name, answer) => {
  const good = await replay();
  const bad = await fetchFrom((_request, response) => response.end(JSON.stringify(answer)));
  const fetcher: typeof fetch = (input, init) =>
    (String(init?.body).includes('returnGeometry=true') ? bad : good)(input, init);
  const source = wisconsinParcels(fetcher, { outlines: true });
  const { records } = await source.lookup(LANDMARKS.capitol, signal());
  expect(records).toMatchObject([{ owner: { names: ['STATE OF WISCONSIN'] } }]);
  expect(records[0]).not.toHaveProperty('outline');
});

test.each([
  [undefined],
  [[]],
  [[[]]],
  [[square, 'x']],
  [[[...square, [2, null]]]],
  [[[...square, [200, 0]]]],
])('%j is no outline', (rings) => {
  expect(toOutline(rings)).toBeUndefined();
});
