import { render, screen } from '@testing-library/react-native';
import geodesic from 'geographiclib-geodesic';
import { Linking } from 'react-native';
import { App } from '../src/App';
import { bounds, toLineString } from '../src/geo';
import { syntheticRoute } from '../src/syntheticRoute';

const mockProps: Record<string, Record<string, unknown>> = {};
jest.mock('@maplibre/maplibre-react-native', () => {
  const stub = (name: string) => (props: { children?: unknown }) => {
    mockProps[name] = props;
    return props.children ?? null;
  };
  return {
    Camera: stub('Camera'),
    GeoJSONSource: stub('GeoJSONSource'),
    Layer: stub('Layer'),
    LogManager: { onLog: () => undefined },
    Map: stub('Map'),
    NetworkManager: { setConnected: () => undefined },
  };
});
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

test('shows the route length that GeographicLib gives', async () => {
  await render(<App />);
  let metres = 0;
  syntheticRoute.slice(1).forEach((to, i) => {
    const from = syntheticRoute[i];
    const s12 = from && geodesic.Geodesic.WGS84.Inverse(from.lat, from.lon, to.lat, to.lon).s12;
    if (s12 === undefined) throw new Error('GeographicLib returned no distance');
    metres += s12;
  });
  expect(screen.getByText(`${(metres / 1000).toFixed(2)} km`)).toBeTruthy();
});

test('draws the route as a line on OpenFreeMap tiles', async () => {
  await render(<App />);
  expect(mockProps['Map']?.['mapStyle']).toMatch(/^https:\/\/tiles\.openfreemap\.org\//);
  expect(mockProps['GeoJSONSource']?.['data']).toEqual(toLineString(syntheticRoute));
  expect(mockProps['Layer']?.['type']).toBe('line');
});

test('credits OpenStreetMap and links to its copyright page', async () => {
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  await render(<App />);
  screen.getByText('Data from OpenStreetMap').props.onPress();
  expect(openURL).toHaveBeenCalledWith('https://www.openstreetmap.org/copyright');
  expect(screen.getByText('© OpenMapTiles')).toBeTruthy();
});

test('GeoJSON has longitude first; bounds run west, south, east, north', () => {
  const route = [
    { lat: 1, lon: -10 },
    { lat: 3, lon: -30 },
    { lat: 2, lon: -20 },
  ];
  expect(toLineString(route).coordinates).toEqual([
    [-10, 1],
    [-30, 3],
    [-20, 2],
  ]);
  expect(bounds(route)).toEqual([-30, 1, -10, 3]);
  const long = Array.from({ length: 100_000 }, () => route).flat();
  expect(bounds(long)).toEqual([-30, 1, -10, 3]);
});
