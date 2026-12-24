import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { loadGeoid } from '../src/index.ts';

const geoid = await loadGeoid();

/** Positions and EGM2008 heights published with GeographicLib: see fixtures/README.md. */
const published = readFileSync(new URL('fixtures/egm2008.txt', import.meta.url), 'utf8')
  .trimEnd()
  .split('\n')
  .map((line) => {
    const [lat, lon, height] = line.split(' ').map(Number) as [number, number, number];
    return { lat, lon, height };
  });

describe('sea level agrees with the test points of GeographicLib', () => {
  const errors = published.map(({ height, ...at }) => Math.abs(geoid.height(at) - height));

  test('within 4 m everywhere', () => {
    expect(errors.length).toBeGreaterThan(2000);
    expect(Math.max(...errors)).toBeLessThan(4);
  });

  test('within 0.15 m in the root mean square', () => {
    const squares = errors.reduce((sum, error) => sum + error * error, 0);
    expect(Math.sqrt(squares / errors.length)).toBeLessThan(0.15);
  });

  test('within 1 m for 995 of 1000 points', () => {
    expect(errors.filter((error) => error > 1).length).toBeLessThan(errors.length / 200);
  });
});

// EGM2008 heights printed by the online GeoidEval 2.5.2, 2026-12-24:
// https://geographiclib.sourceforge.io/cgi-bin/GeoidEval?input=90+0
describe('sea level agrees with GeoidEval', () => {
  // on nodes of the grid only its rounding to 0.1 m is left
  test.each([
    [90, 0, 14.898],
    [90, -180, 14.898],
    [90, 180, 14.898],
    [-90, 0, -30.15],
    [-90, 123.4, -30.15],
    [-90, 180, -30.15],
    [0, 180, 21.2813],
    [0, -180, 21.2813],
    [0, 0, 17.226],
    [0, -0, 17.226],
  ])('at %s, %s', (lat, lon, expected) => {
    expect(Math.abs(geoid.height({ lat, lon }) - expected)).toBeLessThan(0.051);
  });

  test.each([
    [89.75, 179.75, 14.412],
    [-89.75, -179.75, -30.282],
    [89.9, -179.9, 14.709],
    [-89.9, 0.1, -30.045],
    [-17.25, 180, 50.4413],
    [-17.25, -180, 50.4413],
    [66.3, -180, 4.845],
    [43.418, -89.745, -35.3829],
  ])('between nodes at %s, %s', (lat, lon, expected) => {
    expect(Math.abs(geoid.height({ lat, lon }) - expected)).toBeLessThan(0.5);
  });
});

test.each([-90, -89.99, -45.1, 0, 12.3, 89.99, 90])(
  'there is no step at the date line or the prime meridian at latitude %s',
  (lat) => {
    const height = (lon: number) => geoid.height({ lat, lon });
    expect(height(180)).toBe(height(-180));
    expect(Math.abs(height(179.9999999) - height(-179.9999999))).toBeLessThan(1e-5);
    expect(Math.abs(height(0.0000001) - height(-0.0000001))).toBeLessThan(1e-5);
  },
);

test.each([
  [90.1, 0],
  [0, -180.1],
  [NaN, 0],
  [0, NaN],
])('there is no height at the invalid position %s, %s', (lat, lon) => {
  expect(geoid.height({ lat, lon })).toBeNaN();
  expect(geoid.elevation({ lat, lon, altitude: 100 })).toBeUndefined();
});

describe('elevation', () => {
  test('is higher than the altitude where sea level is below the ellipsoid', () => {
    // GeoidEval: sea level is at -35.3829 m
    const elevation = geoid.elevation({ lat: 43.418, lon: -89.745, altitude: 258.6 });
    expect(Math.abs((elevation ?? NaN) - 293.9829)).toBeLessThan(0.5);
  });

  test('is missing without an altitude, not 0', () => {
    expect(geoid.elevation({ lat: 43.418, lon: -89.745 })).toBeUndefined();
    expect(geoid.elevation({ lat: 43.418, lon: -89.745, altitude: NaN })).toBeUndefined();
  });
});

describe('loading', () => {
  afterEach(() => {
    vi.doUnmock('../src/geoid-grid.ts');
    vi.resetModules();
  });

  test('happens once', () => {
    expect(loadGeoid()).toBe(loadGeoid());
  });

  test('is tried again after a failure', async () => {
    vi.resetModules();
    vi.doMock('../src/geoid-grid.ts', () => {
      throw new Error('offline');
    });
    const fresh = await import('../src/geoid.ts');
    await expect(fresh.loadGeoid()).rejects.toThrow();
    vi.doUnmock('../src/geoid-grid.ts');
    expect((await fresh.loadGeoid()).height({ lat: 0, lon: 0 })).toBe(
      geoid.height({ lat: 0, lon: 0 }),
    );
  });
});
