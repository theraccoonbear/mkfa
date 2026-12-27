import { render, screen } from '@testing-library/react-native';
import { Button } from '../src/Button';
import { ICONS } from '../src/icons/shapes';

// Not imported: with the types of Node, those of the app would change.
const { readFileSync } = jest.requireActual<{ readFileSync(path: string): Uint8Array }>('node:fs');
/** The kit's sheet, unchanged; jest runs in the directory of the app. */
const sheet = String(readFileSync('../../assets/brand/interface-icons/sheet.svg'));

/** The order of the kit's spec (assets/brand/COLORS_AND_SPEC.md, step 4). */
const ORDER = [
  'start_recording',
  'pause',
  'stop',
  'my_location',
  'recordings_list',
  'map',
  'land_owner',
  'parcel_boundary',
  'public_land',
  'download_offline',
  'share',
  'delete',
  'climb',
  'descent',
  'distance',
  'time',
  'no_signal',
  'gps_inaccurate',
];

test('the icons are the 18 of the sheet, in its order, with its shapes', () => {
  expect(Object.keys(ICONS)).toEqual(ORDER);
  for (const [at, name] of ORDER.entries()) {
    const id = `icon-${String(at + 1).padStart(2, '0')}_${name}`;
    const group = sheet.split(`<g id="${id}"`)[1]?.split('</g>')[0] ?? '';
    const kinds = [...group.matchAll(/<(\w+) /g)].map((match) => match[1]);
    expect(ICONS[name as keyof typeof ICONS].map((shape) => shape.kind)).toEqual(kinds);
  }
});

test('a button with an icon is still named by its label alone', async () => {
  await render(<Button label="Start" icon="start_recording" onPress={() => undefined} />);
  expect(screen.getByRole('button', { name: 'Start' })).toBeOnTheScreen();
  expect(screen.getByText('Start')).toBeOnTheScreen();
});
