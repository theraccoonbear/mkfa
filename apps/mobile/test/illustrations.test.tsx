import { render, screen } from '@testing-library/react-native';
import { colours } from '../src/colours';
import { Illustration } from '../src/Illustration';
import { ILLUSTRATIONS, type IllustrationName } from '../src/illustrations/shapes';

// Not imported: with the types of Node, those of the app would change.
const { readFileSync } = jest.requireActual<{ readFileSync(path: string): Uint8Array }>('node:fs');
/** The kit's file, unchanged; jest runs in the directory of the app. */
const svg = (name: string) =>
  String(readFileSync(`../../assets/brand/illustrations/${name}.svg`)).replace(
    /<!--[\s\S]*?-->/g,
    '',
  );
const names = Object.keys(ILLUSTRATIONS) as IllustrationName[];

test.each(names)('%s has every shape of the kit, unchanged and in its order', (name) => {
  const drawn = ILLUSTRATIONS[name].map(
    ({ kind, ...attributes }) =>
      `<${kind} ${Object.entries(attributes)
        .map(([key, value]) => `${key.replace(/[A-Z]/g, (l) => `-${l.toLowerCase()}`)}="${value}"`)
        .join(' ')}/>`,
  );
  expect(drawn).toEqual(svg(name).match(/<(?!svg|\/)[^>]*>/g));
});

test.each(names)('%s has only colours of the kit', (name) => {
  const kit: string[] = Object.values(colours);
  const used = JSON.stringify(ILLUSTRATIONS[name]).match(/#\w+/g) ?? [];
  expect(used.length).toBeGreaterThan(0);
  expect(used.filter((colour) => !kit.includes(colour.toLowerCase()))).toEqual([]);
});

test('screen readers skip an illustration', async () => {
  await render(<Illustration name="no-signal" />);
  expect(screen.queryByTestId('no-signal')).toBeNull();
  expect(screen.getByTestId('no-signal', { includeHiddenElements: true })).toBeTruthy();
});
