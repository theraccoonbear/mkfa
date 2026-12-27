import type { Outline } from '@mkfa/core/land';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import geodesic from 'geographiclib-geodesic';
import { describeHere } from '../src/land/describeHere';
import { ParcelLine, useParcelHere } from '../src/land/ParcelHere';
import { PAUSE_MS, ParcelFollower, type Parcels } from '../src/land/parcelFollower';
import parcelsAt from '../../../server/test/land/recordings/wi-parcels.json';

const mockStored = new Map<string, string>();
jest.mock('../src/setting', () => ({
  readSetting: (name: string) => mockStored.get(name),
  writeSetting: (name: string, value: string) => mockStored.set(name, value),
}));

const START = { lat: 43.0747, lon: -89.3842 };
/** So many metres east of the start. */
const east = (metres: number, accuracy = 5) => {
  const { lat2, lon2 } = geodesic.Geodesic.WGS84.Direct(START.lat, START.lon, 90, metres);
  if (lat2 === undefined || lon2 === undefined) throw new Error('GeographicLib gave no point');
  return { lat: lat2, lon: lon2, accuracy };
};
/** A parcel that reaches so far to the west and east of the start, and further to north and south. */
const between = (from: number, to: number, ...names: string[]): Parcels => {
  const [west, right] = [east(from).lon, east(to).lon];
  const [south, north] = [START.lat - 0.01, START.lat + 0.01];
  const ring = [
    [west, south],
    [west, north],
    [right, north],
    [right, south],
    [west, south],
  ] as const;
  const outline: Outline = [[ring]];
  return { status: 'parcel', names, outlines: [outline] };
};

function follow(...answers: Parcels[]) {
  const ask = jest.fn(async () => answers.shift() ?? between(1000, 2000, 'NOBODY'));
  const follower = new ParcelFollower(ask, () => undefined);
  let now = 0;
  return {
    ask,
    /** What it says once an answer to this fix has come. */
    async at(fix: ReturnType<typeof east>, seconds = 60) {
      now += seconds * 1000;
      follower.at(fix, now);
      await new Promise(process.nextTick);
      return follower.at(fix, now);
    },
  };
}

test('asks once for a parcel, however long one stays in it', async () => {
  const { ask, at } = follow(between(-100, 100, 'A'));
  expect(await at(east(0))).toMatchObject({ names: ['A'], metres: expect.closeTo(100, 0) });
  for (const metres of [0, 0, 40, 90]) {
    expect(await at(east(metres))).toMatchObject({ metres: expect.closeTo(100 - metres, 0) });
  }
  expect(ask).toHaveBeenCalledTimes(1);
});

test('asks for the next parcel only when the fix is outside by more than its accuracy', async () => {
  const { ask, at } = follow(between(-100, 100, 'A'), between(100, 200, 'B'));
  await at(east(0));
  expect(await at(east(115, 20))).toMatchObject({ names: ['A'] });
  expect(ask).toHaveBeenCalledTimes(1);
  expect(await at(east(115, 10))).toMatchObject({ names: ['B'] });
  expect(ask).toHaveBeenCalledTimes(2);
  // Back and forth between parcels that are known.
  expect(await at(east(80))).toMatchObject({ names: ['A'] });
  expect(await at(east(120))).toMatchObject({ names: ['B'] });
  expect(ask).toHaveBeenCalledTimes(2);
});

test('waits between requests and keeps a rough position to itself', async () => {
  const { ask, at } = follow(between(-10, 10, 'A'), between(90, 110, 'B'));
  expect(await at(east(0, 150))).toEqual({ status: 'rough' });
  expect(ask).not.toHaveBeenCalled();
  await at(east(0));
  const early = PAUSE_MS / 1000 - 1;
  expect(await at(east(100), early)).toEqual({ status: 'asking' });
  expect(ask).toHaveBeenCalledTimes(1);
  expect(await at(east(100), 1)).toMatchObject({ names: ['B'] });
});

test.each(['none', 'failed', 'offline'] as const)(
  'an answer without a parcel (%s) holds for 50 m',
  async (status) => {
    const nothing: Parcels = { status, names: [], outlines: [] };
    const { ask, at } = follow(nothing, nothing);
    for (const metres of [0, 0, 49]) expect(await at(east(metres))).toMatchObject({ status });
    expect(ask).toHaveBeenCalledTimes(1);
    await at(east(51));
    expect(ask).toHaveBeenCalledTimes(2);
  },
);

test('the line has the owner and a distance no better than what is known', () => {
  const parcel = (metres: number | undefined, ...names: string[]) =>
    ({ status: 'parcel', names, outlines: [], metres }) as const;
  const state = 'STATE OF WISCONSIN';
  expect(describeHere(parcel(47, state), 5, 'km')).toBe(`${state}, boundary in 40 m`);
  expect(describeHere(parcel(47, state), 5, 'mi')).toBe(`${state}, boundary in 150 ft`);
  expect(describeHere(parcel(1290, state), 5, 'km')).toBe(`${state}, boundary in 1.2 km`);
  expect(describeHere(parcel(400, state), 5, 'mi')).toBe(`${state}, boundary in 0.2 mi`);
  expect(describeHere(parcel(47, state), 60, 'km')).toBe(
    `${state}, at or near the boundary: the position is known to 60 m`,
  );
  // The parcel map is not that good.
  expect(describeHere(parcel(4, state), 3, 'km')).toMatch(/at or near the boundary.* 10 m$/);
  expect(describeHere(parcel(undefined, state), 5, 'km')).toBe(`${state}, boundary not known`);
  expect(describeHere(parcel(47, 'A', 'B', 'C'), 5, 'km')).toMatch(/^A and 2 more, /);
  expect(describeHere(parcel(47), 5, 'km')).toMatch(/^Owner not known, /);
  const withheld = { ...parcel(47), withheld: true };
  expect(describeHere(withheld, 5, 'km')).toBe(
    'Owner name not published by the county, boundary in 40 m',
  );
  expect(describeHere({ ...parcel(47, state), withheld: true }, 5, 'km')).toMatch(/^STATE OF /);
});

test('nothing is sent before it is switched on, and the choice is remembered', async () => {
  const fetcher = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const outlines = String(init?.body).includes('returnGeometry=true');
    const found = parcelsAt.find(
      ({ url, form }) =>
        url === String(input) &&
        (!url.endsWith('/query') ||
          (form.includes(encodeURIComponent('-89.3842')) &&
            form.includes('returnGeometry=true') === outlines)),
    );
    return new Response(JSON.stringify(found?.response));
  });
  const wait = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));
  const fix = { ...START, accuracy: 5 };
  const { result } = await renderHook(() => useParcelHere(fix, 0));
  await wait();
  expect(fetcher).not.toHaveBeenCalled();

  const line = () => <ParcelLine parcel={result.current} status="recording" accuracy={5} />;
  const view = await render(line());
  await fireEvent.press(screen.getByText('Show whose land I am on'));
  expect(screen.getByText(/your position is sent .* to the parcel service/)).toBeTruthy();
  expect(fetcher).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Show owners'));
  await wait();
  expect(fetcher).toHaveBeenCalled();
  expect([...mockStored.values()]).toEqual(['on']);
  expect(result.current.outlines).toHaveLength(1);
  await view.rerender(line());
  expect(screen.getByText(/^STATE OF WISCONSIN, boundary in \d+ m$/)).toBeTruthy();

  await fireEvent.press(screen.getByText('Hide'));
  await wait();
  expect(result.current.outlines).toBeUndefined();
  expect([...mockStored.values()]).toEqual(['off']);
  fetcher.mockRestore();
});
