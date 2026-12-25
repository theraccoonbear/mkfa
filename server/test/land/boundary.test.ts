import { boundaryFrom, minnesotaParcels, wisconsinParcels, type Outline } from '@mkfa/core/land';
import geodesic from 'geographiclib-geodesic';
import { expect, test } from 'vitest';
import { LANDMARKS } from './landmarks.ts';
import { replay } from './replay.ts';

type Point = { readonly lat: number; readonly lon: number };

const metresBetween = (a: Point, b: Point) => {
  const { s12 } = geodesic.Geodesic.WGS84.Inverse(a.lat, a.lon, b.lat, b.lon);
  if (s12 === undefined) throw new Error('GeographicLib returned no distance');
  return s12;
};

/** The shortest of GeographicLib's distances to points along each side, closer and closer together. */
function reference(from: Point, outline: Outline): number {
  let least = Infinity;
  for (const ring of outline.flat()) {
    ring.slice(1).forEach(([x2, y2], i) => {
      const [x1 = 0, y1 = 0] = ring[i] ?? [];
      const at = (t: number) =>
        metresBetween(from, { lat: y1 + t * (y2 - y1), lon: x1 + t * (x2 - x1) });
      let [low, high] = [0, 1];
      while (high - low > 1e-7) {
        const third = (high - low) / 3;
        if (at(low + third) < at(high - third)) high -= third;
        else low += third;
      }
      least = Math.min(least, at((low + high) / 2));
    });
  }
  return least;
}

async function outlineAt(place: keyof typeof LANDMARKS): Promise<Outline> {
  const create = LANDMARKS[place].lon > -91 ? wisconsinParcels : minnesotaParcels;
  const source = create(await replay(), { outlines: true });
  const { records } = await source.lookup(LANDMARKS[place], AbortSignal.timeout(5000));
  if (!records[0]?.outline) throw new Error('no outline');
  return records[0].outline;
}

test.each([
  ['capitol', 1],
  ['devilsLakeBluff', 2],
  ['minnehaha', 1],
  ['harrietIsland', 7],
] as const)('distances to the boundary at %s agree with GeographicLib', async (place, parts) => {
  const outline = await outlineAt(place);
  expect(outline).toHaveLength(parts);
  const { lat, lon } = LANDMARKS[place];
  // The service gave this parcel for this point, so the point is in it.
  expect(boundaryFrom({ lat, lon }, outline).inside).toBe(true);
  for (const north of [-0.02, -0.003, -0.0004, 0, 0.0004, 0.003, 0.02]) {
    for (const east of [-0.02, -0.003, -0.0004, 0, 0.0004, 0.003, 0.02]) {
      const from = { lat: lat + north, lon: lon + east };
      const expected = reference(from, outline);
      const { metres } = boundaryFrom(from, outline);
      expect(Math.abs(metres - expected)).toBeLessThan(0.01 + expected * 1e-4);
    }
  }
});

test('a hole is outside, and its edge is a boundary', async () => {
  const outline = await outlineAt('harrietIsland');
  const hole = outline.flatMap(([, ...holes]) => holes)[0] ?? [];
  const corners = hole.slice(1);
  const middle = {
    lon: corners.reduce((sum, [lon]) => sum + lon, 0) / corners.length,
    lat: corners.reduce((sum, [, lat]) => sum + lat, 0) / corners.length,
  };
  const { inside, metres } = boundaryFrom(middle, outline);
  expect(inside).toBe(false);
  expect(Math.abs(metres - reference(middle, [[hole]]))).toBeLessThan(0.01);
});
