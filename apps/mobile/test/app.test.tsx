import { act, render, screen } from '@testing-library/react-native';
import { Platform, Text as MockText } from 'react-native';
import type { RecorderState } from '../modules/recorder';

let mockState: () => Promise<Pick<RecorderState, 'status'>>;
jest.mock('../modules/recorder', () => ({
  recorder: { available: true, state: () => mockState() },
  readForeignText: undefined,
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('../src/land/MapScreen', () => ({ MapScreen: () => <MockText>the map</MockText> }));
jest.mock('../src/kept/KeptScreen', () => ({ KeptScreen: () => null }));
jest.mock('../src/kept/kept', () => ({ kept: { available: true, start: () => mockStart() } }));
const mockStart = jest.fn();
jest.mock('../src/record/RecordScreen', () => ({
  RecordScreen: ({ openMap }: { openMap?: () => void }) => (
    <MockText>the recorder{openMap && ', with a way to the map'}</MockText>
  ),
}));
jest.mock('../src/history/RecordingsScreen', () => ({ RecordingsScreen: () => null }));
jest.mock('../src/history/RecordingScreen', () => ({ RecordingScreen: () => null }));
jest.mock('../src/gpx/ImportScreen', () => ({ ImportScreen: () => null }));
jest.mock('../src/gpx/files', () => ({ pickFile: jest.fn(), removeOldExports: () => undefined }));
jest.mock('../src/gpx/useIncomingFile', () => ({ useIncomingFile: () => undefined }));

// The first screen depends on the platform when the modules are loaded.
jest.replaceProperty(Platform, 'OS', 'android');
const { App } = jest.requireActual<typeof import('../src/App')>('../src/App');

const open = async () => {
  await render(<App />);
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
};

test.each(['recording', 'paused', 'interrupted'] as const)(
  'opens on the recorder while a recording is unfinished: %s',
  async (status) => {
    mockState = async () => ({ status });
    await open();
    expect(screen.getByText('the recorder, with a way to the map')).toBeTruthy();
    expect(screen.queryByText('the map')).toBeNull();
  },
);

test('opens on the map otherwise, also when the recorder does not answer', async () => {
  mockState = async () => ({ status: 'idle' });
  await open();
  expect(screen.getByText('the map')).toBeTruthy();
  // Goes on with a map that was being kept.
  expect(mockStart).toHaveBeenCalled();
  await screen.unmount();
  mockState = () => Promise.reject(new Error('disk full'));
  await open();
  expect(screen.getByText('the map')).toBeTruthy();
});
