import { fireEvent, render, screen } from '@testing-library/react-native';
import { Linking, Platform } from 'react-native';
import app from '../app.json';
import { AboutScreen } from '../src/about/AboutScreen';
import { APP_LINKS, PLACE_CREDITS, PLACE_LICENCES, TERMS } from '../src/about/links';
import { LOCKUP, LOCKUP_VIEW_BOX } from '../src/about/lockup';
import { MAP_CREDITS } from '../src/Attribution';
import { colours } from '../src/colours';
import { BOUNDARIES_NOTE } from '../src/land/describe';
import { readLicence } from '../src/places/data';

jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
// Not imported: with the types of Node, those of the app would change.
const { existsSync, readFileSync } = jest.requireActual<{
  existsSync(path: string): boolean;
  readFileSync(path: string): Uint8Array;
}>('node:fs');
/** Jest runs in the directory of the app. */
const ROOT = '../..';

jest.replaceProperty(Platform, 'OS', 'android');
jest.mock('../src/places/data', () => ({ readLicence: jest.fn() }));

const back = jest.fn();
const fetcher = jest.spyOn(globalThis, 'fetch');
beforeEach(async () => {
  jest.clearAllMocks();
  jest
    .mocked(readLicence)
    .mockImplementation(async (file) => String(readFileSync(`assets/places/${file}`)));
  await render(<AboutScreen back={back} />);
});

test('names the app in full and says what KFA does', () => {
  expect(screen.getByRole('header', { name: 'About mkfa' })).toBeTruthy();
  expect(
    screen.getByRole('heading', { name: 'Mapper with Key Facilitated Ablation' }),
  ).toBeTruthy();
  expect(screen.getByText(/^KFA, the clean-up of the GPS track, keeps implausible/)).toBeTruthy();
});

test('the version and the commit can be selected; without git the commit is not known', () => {
  const lines = screen.getByText(`Version ${app.expo.version}\nCommit not known`);
  expect(lines.props.selectable).toBe(true);
});

test('has the notice, every source and every credit', () => {
  expect(screen.getByText(new RegExp(`^${BOUNDARIES_NOTE}.* no legal advice\\.$`))).toBeTruthy();
  for (const name of [
    /Protected Areas Database of the United States/,
    /Wisconsin Statewide Parcels/,
    /Parcels of the seven Twin Cities metro counties, Minnesota/,
    /Parcels of Minnesota counties outside the metro, compiled by MnGeo/,
    /Terrain Tiles.*courtesy of the U\.S\. Geological Survey/,
    /^Kinds and positions of saved places.*Open Database License.*CDLA Permissive 2\.0, Apache 2\.0/,
  ]) {
    expect(screen.getByText(name)).toBeTruthy();
  }
  for (const { label } of [...MAP_CREDITS, ...PLACE_CREDITS])
    expect(screen.getByRole('link', { name: label })).toBeTruthy();
});

test('a link opens a fixed address, and nothing is asked for before', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
  for (const { label, url } of [...MAP_CREDITS, ...PLACE_CREDITS, ...TERMS, ...APP_LINKS]) {
    await fireEvent.press(screen.getByRole('link', { name: label }));
    expect(open).toHaveBeenLastCalledWith(url);
    expect(url).toMatch(/^https:\/\/[^?#]+$/);
  }
  expect(fetcher).not.toHaveBeenCalled();
});

test('the files that it links to are in the repository', () => {
  const files = [...PLACE_CREDITS, ...TERMS, ...APP_LINKS].flatMap(
    ({ url }) => url.split('/blob/main/')[1] ?? [],
  );
  expect(files).toHaveLength(8);
  expect(files.filter((file) => !existsSync(`${ROOT}/${file}`))).toEqual([]);
});

test('the licences of the place data are in the app, and shown when asked for', async () => {
  const beginnings = [
    /Open Data Commons Open Database License \(ODbL\)/,
    /^Community Data License Agreement - Permissive - Version 2\.0/,
    /^Apache License/,
    /^© 2026 Foursquare Labs, Inc\. All rights reserved\./,
    /^Creative Commons Legal Code/,
  ];
  expect(PLACE_LICENCES).toHaveLength(beginnings.length);
  for (const [i, { label }] of PLACE_LICENCES.entries()) {
    const text = beginnings[i] as RegExp;
    expect(screen.queryByText(text)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: label }));
    expect(await screen.findByText(text)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: label }));
  }
  expect(fetcher).not.toHaveBeenCalled();
});

test('the lockup has every shape of the kit, unchanged and in its order', () => {
  const svg = String(readFileSync(`${ROOT}/assets/brand/brand-mark/lockup-horizontal.svg`));
  const group = /<g transform="([^"]*)">([\s\S]*)<\/g>/.exec(svg);
  const inGroup: string[] = group?.[2]?.match(/<[^>]*>/g) ?? [];
  expect(inGroup).toHaveLength(14);
  const expected = (svg.match(/<(?!svg|\/|g )[^>]*>/g) ?? []).map((shape) =>
    inGroup.includes(shape) ? shape.replace('/>', ` transform="${group?.[1]}"/>`) : shape,
  );
  const drawn = LOCKUP.map(
    ({ kind, ...attributes }) =>
      `<${kind} ${Object.entries(attributes)
        .map(([key, value]) => `${key.replace(/[A-Z]/g, (l) => `-${l.toLowerCase()}`)}="${value}"`)
        .join(' ')}/>`,
  );
  expect(drawn).toEqual(expected);
  expect(svg).toContain(`viewBox="${LOCKUP_VIEW_BOX}"`);
  const kit: string[] = Object.values(colours);
  const used = JSON.stringify(LOCKUP).match(/#\w+/g) ?? [];
  expect(used.filter((colour) => !kit.includes(colour.toLowerCase()))).toEqual([]);
});

test('screen readers skip the lockup, since the title says the same', () => {
  expect(screen.queryByTestId('lockup')).toBeNull();
  expect(screen.getByTestId('lockup', { includeHiddenElements: true })).toBeTruthy();
});
