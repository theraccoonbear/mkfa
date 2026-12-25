import type { LandRecord, SourceResult } from '@mkfa/core/land';
import { render, screen } from '@testing-library/react-native';
import geodesic from 'geographiclib-geodesic';
import { circle } from '../src/geo';
import { describeCategory, headline } from '../src/land/describe';
import { LandPanel } from '../src/land/LandPanel';
import recordings from '../../../server/test/land/recordings/pad-us.json';

const source = { id: 'pad-us', name: 'PAD-US', date: '2025-06-04', attribution: 'USGS' };
const match = (...records: Omit<LandRecord, 'kind'>[]): SourceResult => ({
  ...source,
  status: 'match',
  records: records.map((record) => ({ kind: 'protected-area', ...record })),
});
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

test('unknown and failed are neither private nor each other', async () => {
  const unknown = headline({ ...source, status: 'unknown' });
  const failed = headline({ id: 'pad-us', name: 'PAD-US', status: 'failed' });
  expect(unknown).toMatch(/^Unknown.*public or private/);
  expect(failed).toMatch(/failed/);
  expect(failed).not.toMatch(/unknown|private/i);
  expect(headline(undefined)).toMatch(/^Unknown.*only the United States/);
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
  await render(<LandPanel land={{ status: 'answered', result }} retry={() => undefined} />);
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

test('the circle has the radius that GeographicLib measures, within 1 %', () => {
  const centre = { lat: 43.418, lon: -89.745 };
  const [ring = []] = circle(centre, 5000).coordinates;
  expect(ring[0]).toEqual(ring.at(-1));
  for (const [lon = 0, lat = 0] of ring) {
    const { s12 = 0 } = geodesic.Geodesic.WGS84.Inverse(centre.lat, centre.lon, lat, lon);
    expect(Math.abs(s12 / 5000 - 1)).toBeLessThan(0.01);
  }
});
