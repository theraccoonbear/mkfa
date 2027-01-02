import { HOME, lineage, pathOf, screenAt, type Screen } from '../src/navigation';

const screens: Screen[] = [HOME, { name: 'recordings' }, { name: 'recording', id: 12 }];
const about: Screen = { name: 'about' };
const examples: Screen[] = [{ name: 'examples' }, { name: 'example', id: 3 }];

test('every screen is found again by its path', () => {
  for (const screen of [...screens, ...examples, about])
    expect(screenAt(pathOf(screen))).toEqual(screen);
});

test('back leads from a recording over the list to the recorder', () => {
  expect(lineage({ name: 'recording', id: 12 })).toEqual(screens);
});

test('the examples lie on the list and are not mixed with it', () => {
  expect(lineage({ name: 'example', id: 3 })).toEqual([...screens.slice(0, 2), ...examples]);
});

test('the offline maps lie on the first screen', () => {
  expect(lineage({ name: 'kept' })).toEqual([HOME, { name: 'kept' }]);
});

test('the lists of saved places lie on the first screen, and their export on them', () => {
  const places: Screen = { name: 'places' };
  expect(lineage({ name: 'placeList', id: 3 })).toEqual([
    HOME,
    places,
    { name: 'placeList', id: 3 },
  ]);
  expect(lineage({ name: 'placesCross' })).toEqual([HOME, places, { name: 'placesCross' }]);
  expect(lineage({ name: 'placesImport' })).toEqual([HOME, places, { name: 'placesImport' }]);
});

test('the screen about the app lies on the list', () => {
  expect(lineage(about)).toEqual([...screens.slice(0, 2), about]);
});

test.each(['nonsense', 'recordings/', 'recordings/x', 'recordings/-1', 'recordings/1/2'])(
  'the path "%s" leads to the first screen',
  (path) => {
    expect(screenAt(path)).toEqual(HOME);
  },
);
