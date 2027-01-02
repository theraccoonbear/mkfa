import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Linking, Platform, Text as MockText } from 'react-native';
import { notesOf, preview } from '../src/places/preview';
import type {
  Correction,
  NewList,
  SavedPlaces,
  Spot,
  StoredList,
  StoredPlace,
} from '../src/places/store';

// Wrigley Field is Google's own example of an address; everything else is made up.
const FIELD =
  'https://www.google.com/maps/place/Wrigley+Field/data=!4m2!3m1!1s0x880fd3b2e59adf21:0x1cea3ee176ddd646';
const HEADER = 'Title,Note,URL,Tags,Comment';
const GO = `${HEADER}\nWrigley Field,Tour,${FIELD},,\nSomewhere,,,,\nA page,,https://example.org/,,\n"x"y,,,,\n`;

/** As the store on the phone, without its rules about what a later export removes. */
let mockLists: (StoredList & { found: StoredPlace[] })[];
let mockFiles: Record<string, Awaited<ReturnType<SavedPlaces['readExport']>>>;
const EMPTY = {
  ...{ description: null, exportedAt: null, origin: 'mkfa' as const, places: 0 },
  found: [] as StoredPlace[],
};
const mockStore: jest.Mocked<SavedPlaces> = {
  isExport: jest.fn(async (uri) => uri in mockFiles),
  readExport: jest.fn(async (uri) => {
    const file = mockFiles[uri];
    if (!file) throw new Error(`secret ${uri}`);
    return file;
  }),
  lists: jest.fn(async () => ({ lists: mockLists, damagedFiles: 0 })),
  places: jest.fn(async (id) => mockLists.find((list) => list.id === id)?.found ?? []),
  add: jest.fn(async (lists: readonly NewList[]) =>
    lists.map(({ name, places, replaces }) => {
      const id = replaces ?? mockLists.length + 1;
      const found = places.map((place, i) => ({
        id: i + 1,
        title: place.title ?? null,
        note: place.note ?? null,
        url: place.url ?? null,
        tags: place.tags,
        comment: place.comment ?? null,
        lookup: null,
        candidates: [],
        facts: [],
        text: null,
        corrections: {},
        offered: [],
      }));
      mockLists = mockLists.filter((list) => list.id !== id);
      mockLists.push({
        id,
        name,
        description: null,
        exportedAt: null,
        origin: 'export',
        places: found.length,
        found,
      });
      return id;
    }),
  ),
  remove: jest.fn(async (id) => void (mockLists = mockLists.filter((list) => list.id !== id))),
  removeImported: jest.fn(async () => void (mockLists = [])),
  areShareTargets: jest.fn(async () => true),
  make: jest.fn(async (name) => {
    const id = mockLists.length + 1;
    mockLists.push({ ...EMPTY, id, name });
    return id;
  }),
  rename: jest.fn(async (id, name) => {
    mockLists = mockLists.map((list) => (list.id === id ? { ...list, name } : list));
  }),
  savedAt: jest.fn<Promise<null>, [Spot]>(async () => null),
  listsWith: jest.fn<Promise<number[]>, [number]>(async () => []),
  save: jest.fn<Promise<number>, [number, number | null, Spot]>(async () => 1),
  correct: jest.fn<Promise<void>, [number, Spot]>(async () => undefined),
  setCorrections: jest.fn<Promise<void>, [readonly Correction[]]>(async () => undefined),
  takeOut: jest.fn<Promise<void>, [number, number]>(async () => {
    mockLists = mockLists.map((list) => ({ ...list, found: [] }));
  }),
  putBack: jest.fn<Promise<void>, [number, number]>(async () => undefined),
  setShareTargets: jest.fn<Promise<void>, [boolean]>(async () => undefined),
};
jest.mock('../src/places/store', () => ({
  get savedPlaces() {
    return mockStore;
  },
}));
let mockPicked: string[] = [];
jest.mock('../src/places/files', () => ({ pickExports: async () => mockPicked }));
let mockOpen: (file: { uri: string }) => void;
jest.mock('../src/gpx/useIncomingFile', () => ({
  useIncomingFile: (open: typeof mockOpen) => void (mockOpen = open),
}));
jest.mock('../src/gpx/files', () => ({ pickFile: jest.fn(), removeOldExports: () => undefined }));
jest.mock('../src/gpx/ImportScreen', () => ({ ImportScreen: () => <MockText>GPX</MockText> }));
jest.mock('../modules/recorder', () => ({
  recorder: { available: true, state: async () => ({ status: 'idle' }) },
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('../src/land/MapScreen', () => ({
  MapScreen: ({ openPlaces }: { openPlaces?: () => void }) => (
    <MockText onPress={openPlaces}>to the places</MockText>
  ),
}));
jest.mock('../src/kept/KeptScreen', () => ({ KeptScreen: () => null }));
jest.mock('../src/kept/kept', () => ({ kept: { available: true, start: () => undefined } }));
jest.mock('../src/record/RecordScreen', () => ({ RecordScreen: () => null }));
jest.mock('../src/history/RecordingsScreen', () => ({ RecordingsScreen: () => null }));
jest.mock('../src/history/RecordingScreen', () => ({ RecordingScreen: () => null }));

// The first screen depends on the platform when the modules are loaded.
jest.replaceProperty(Platform, 'OS', 'android');
const { App } = jest.requireActual<typeof import('../src/App')>('../src/App');

const wait = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));
const press = async (label: string) => {
  await fireEvent.press(screen.getByText(label));
  await wait();
};
const file = (name: string | null, text: string) => ({ name, text, time: null });
const offer = async (uri: string) => {
  await act(() => mockOpen({ uri }));
  await wait();
};

beforeEach(async () => {
  jest.clearAllMocks();
  mockLists = [];
  mockFiles = {
    'content:zip': { files: [file('Want to go', GO), file('videos', 'Id,Url\n1,https://x.org')] },
    'content:damaged': { fault: 'damaged' },
    'content:none': { files: [] },
  };
});

const start = async () => {
  await render(<App />);
  await wait();
};

test('an export is shown, stored when asked to, and its places open in Google Maps', async () => {
  const openUrl = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined as never);
  await start();
  await press('to the places');
  expect(screen.getByText(/deselect all products, then choose only “Saved”/)).toBeTruthy();
  mockPicked = ['content:zip'];
  await press('Open export');
  expect(screen.getByText('Want to go')).toBeTruthy();
  expect(screen.getByText('2 places')).toBeTruthy();
  expect(screen.getByText('1 entry may not be a place, and will be marked.')).toBeTruthy();
  expect(screen.getByText(/^Left out: 1 entry that is not a place/)).toBeTruthy();
  expect(screen.getByText('1 row cannot be read: line 5, a quotation mark is wrong.')).toBeTruthy();
  expect(screen.getByText(/^1 other CSV file/)).toBeTruthy();
  expect(mockStore.add).not.toHaveBeenCalled();
  await press('Store 1 list');
  await press('Want to go');
  expect(screen.getByText('Tour')).toBeTruthy();
  expect(screen.getAllByText('May not be a place')).toHaveLength(1);
  await press('Open in Google Maps');
  expect(openUrl.mock.calls).toEqual([[FIELD]]);
  await press('Delete this list');
  expect(mockStore.remove).not.toHaveBeenCalled();
  await press('Delete');
  expect(mockStore.remove).toHaveBeenCalledWith(1);
  expect(screen.queryByText('Want to go')).toBeNull();
});

test('cancelling stores nothing', async () => {
  await start();
  await offer('content:zip');
  await press('Cancel');
  expect(mockStore.add).not.toHaveBeenCalled();
  expect(screen.getByText('Open export')).toBeTruthy();
});

test('a list that is there is replaced only when it is chosen', async () => {
  await start();
  await offer('content:zip');
  await press('Store 1 list');
  await offer('content:zip');
  expect(screen.getByText('Already stored, with 2 places. Choose it to replace it.')).toBeTruthy();
  expect(screen.queryByText(/^Store/)).toBeNull();
  await fireEvent(screen.getByLabelText('Replace Want to go'), 'valueChange', true);
  await press('Store 1 list');
  expect(mockStore.add.mock.calls.map(([[list]]) => list?.replaces)).toEqual([undefined, 1]);
  expect(mockLists).toHaveLength(1);
});

test('what cannot be read is said in plain words, without what the file says', async () => {
  await start();
  await offer('content:damaged');
  expect(screen.getByText(/^The archive is damaged or incomplete/)).toBeTruthy();
  await offer('content:none');
  expect(screen.queryByText(/^The archive is damaged/)).toBeNull();
  expect(screen.getByText('There is no list of saved places in the file.')).toBeTruthy();
  mockStore.add.mockRejectedValueOnce(new Error('secret'));
  await offer('content:zip');
  await press('Store 1 list');
  expect(screen.getByText('Nothing was stored. Is the storage full?')).toBeTruthy();
  expect(screen.queryByText(/secret/)).toBeNull();
});

test('a file that is no export goes to the screen for GPX files', async () => {
  await start();
  await offer('content:other');
  expect(screen.getByText('GPX')).toBeTruthy();
});

test('all lists are deleted together', async () => {
  await start();
  await offer('content:zip');
  await press('Store 1 list');
  await press('Delete all lists');
  await press('Delete');
  expect(mockStore.removeImported).toHaveBeenCalled();
  expect(screen.queryByText('Want to go')).toBeNull();
});

test('files of several archives are taken together, and equal names are told apart', async () => {
  mockFiles['content:second'] = {
    files: [file('Want to go', `Titel,Notiz,URL\nA,,${FIELD}`), file(null, HEADER)],
  };
  const found = await preview(mockStore, ['content:zip', 'content:second', 'x'], () => false);
  expect(found?.lists.map(({ name }) => name)).toEqual([
    'Want to go',
    'Want to go (2)',
    'List without a name',
  ]);
  expect(found?.problems).toEqual(['The file cannot be read.']);
  expect(found?.lists[1] && notesOf(found.lists[1])).toEqual([
    'The names of the columns are not known, so they were guessed. The first place is “A”.',
  ]);
  expect(await preview(mockStore, ['content:zip'], () => true)).toBeUndefined();
});

test('a shared place says that its position is not known, unless its link had one', async () => {
  const shared = {
    ...{ note: null, tags: [], comment: null, lookup: null, candidates: [], facts: [] },
    ...{ corrections: {}, offered: [] },
    url: 'https://maps.app.goo.gl/AbCdEf123456',
  };
  mockLists = [
    {
      ...{
        id: 1,
        name: 'Want to go',
        description: null,
        exportedAt: null,
        origin: 'export',
        places: 3,
      },
      found: [
        { ...shared, id: 1, title: 'Example Bakery', text: 'Example Bakery\nlink' },
        { ...shared, id: 2, title: null, text: '(608) 555-0100' },
        {
          ...{ ...shared, id: 3, title: 'Dropped pin', text: 'Dropped pin' },
          facts: [{ source: 'address', lat: 43.418, lon: -89.745, address: null, kinds: null }],
        },
      ],
    },
  ];
  await start();
  await press('to the places');
  await press('Want to go');
  expect(screen.getByText('Example Bakery')).toBeTruthy();
  expect(screen.getByText('(608) 555-0100')).toBeTruthy();
  const unknown = 'Shared from Google Maps. Its position is not known yet.';
  expect(screen.getAllByText(unknown)).toHaveLength(2);
  expect(screen.getByText('Shared from Google Maps.')).toBeTruthy();
  expect(screen.getAllByText('Open in Google Maps')).toHaveLength(3);
  expect(screen.queryByText('May not be a place')).toBeNull();
});

test('the lists can be taken out of the share sheet', async () => {
  await start();
  await press('to the places');
  // React Native's own name of the value on Android.
  const box = () => screen.getByLabelText('Show my lists in Android\u{2019}s share sheet');
  await fireEvent(box(), 'valueChange', false);
  await wait();
  expect(mockStore.setShareTargets).toHaveBeenCalledWith(false);
  expect(box().props['on']).toBe(false);
});

test('a list is made and renamed, and a place taken out of it and put back', async () => {
  await start();
  await press('to the places');
  await press('New list');
  await press('Make list');
  expect(screen.getByText('Type a name first.')).toBeTruthy();
  const field = () => screen.getByLabelText('Name of the list');
  await fireEvent.changeText(field(), ' Swims ');
  await press('Make list');
  expect(mockStore.make).toHaveBeenCalledWith('Swims');
  await press('New list');
  await fireEvent.changeText(field(), 'Swims');
  await press('Make list');
  expect(screen.getByText('There is a list with this name already.')).toBeTruthy();
  await press('Cancel');

  const found: StoredPlace = {
    ...{ id: 7, title: null, note: null, tags: [], comment: null, lookup: null, text: null },
    ...{ candidates: [], corrections: {}, offered: [] },
    url: 'https://www.google.com/maps/search/?api=1&query=43.418000%2C-89.745000',
    facts: [{ source: 'user', lat: 43.418, lon: -89.745, address: null, kinds: ['water', 'new'] }],
  };
  mockLists = mockLists.map((list) => ({ ...list, found: [found] }));
  await press('Swims');
  expect(screen.getByText('Point at 43.41800, -89.74500')).toBeTruthy();
  expect(screen.getByText('Water')).toBeTruthy();
  expect(screen.getByText('1 place')).toBeTruthy();
  expect(screen.getByText('Open in Google Maps')).toBeTruthy();
  await press('Take out of the list');
  expect(mockStore.takeOut).toHaveBeenCalledWith(1, 7);
  expect(screen.getByText('Taken out of this list: Point at 43.41800, -89.74500.')).toBeTruthy();
  expect(screen.queryByText('Water')).toBeNull();
  await press('Undo');
  expect(mockStore.putBack).toHaveBeenCalledWith(1, 7);
  expect(screen.queryByText('Undo')).toBeNull();

  await press('Rename list');
  await fireEvent.changeText(field(), 'Lakes');
  await press('Rename');
  expect(mockStore.rename).toHaveBeenCalledWith(1, 'Lakes');
  expect(screen.getByText('Lakes')).toBeTruthy();
});

test('a list of an export keeps its name, by which the next export finds it', async () => {
  await start();
  await offer('content:zip');
  await press('Store 1 list');
  await press('Want to go');
  expect(screen.queryByText('Rename list')).toBeNull();
});
