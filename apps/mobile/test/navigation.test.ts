import { HOME, lineage, pathOf, screenAt, type Screen } from '../src/navigation';

const screens: Screen[] = [HOME, { name: 'recordings' }, { name: 'recording', id: 12 }];

test('every screen is found again by its path', () => {
  for (const screen of screens) expect(screenAt(pathOf(screen))).toEqual(screen);
});

test('back leads from a recording over the list to the recorder', () => {
  expect(lineage({ name: 'recording', id: 12 })).toEqual(screens);
});

test.each(['nonsense', 'recordings/', 'recordings/x', 'recordings/-1', 'recordings/1/2'])(
  'the path "%s" leads to the first screen',
  (path) => {
    expect(screenAt(path)).toEqual(HOME);
  },
);
