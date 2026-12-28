import { EMPTY_TRACK, extendTrack, JudgedRoute } from '@mkfa/core';
import type { Leg } from '../../../packages/core/test/flaky';
import { MPH, travel } from '../../../packages/core/test/rides';
import type { Fix, Recording } from '../modules/recorder';
import { choiceOf, choose } from '../src/history/choice';
import { createExamples } from '../src/history/examples';
import { currentVersion, isCurrent, noteOf, summarize } from '../src/history/summary';
import { viewOf } from '../src/history/view';
import { read } from '../src/record/read';

const mockSettings = new Map<string, string>();
jest.mock('../src/setting', () => ({
  readSetting: (name: string) => mockSettings.get(name),
  writeSetting: (name: string, value: string) => void mockSettings.set(name, value),
}));

const hike = (minutes: number): Leg => ({ seconds: minutes * 60, speed: 1.4 });
const drive = (minutes: number, mph = 40): Leg => ({ seconds: minutes * 60, speed: mph * MPH });
const MINUTE = 60_000;

/** Made-up travel with a fix a second. The recording ends so many milliseconds after the last one. */
function recorded(legs: readonly Leg[], after = 0) {
  const fixes = travel({ legs }, { seed: 9 }).fixes.map((fix, i): Fix =>
    Object.freeze({ ...fix, id: i + 1 }),
  );
  const [startedAt = 0, last = 0] = [fixes[0]?.time, fixes.at(-1)?.time];
  const endedAt = last + after;
  const recording: Recording = {
    id: 7,
    startedAt,
    endedAt,
    segments: [{ id: 1, cause: 'START', startedAt, endedAt }],
  };
  const source = {
    ...createExamples(),
    find: async () => recording,
    fixes: async (_: number, from: number) => fixes.slice(from, from + 700),
  };
  const view = async () => {
    const shown = await read(source, recording, undefined);
    const found = shown && (await viewOf(source, shown, choiceOf(recording)));
    if (!found) throw new Error('not read');
    return found;
  };
  return { fixes, recording, source, view, received: extendTrack<Fix>(EMPTY_TRACK, fixes) };
}
/** What the whole recording is after KFA. */
function judged(fixes: readonly Fix[]) {
  const route = new JudgedRoute();
  const points = [...route.add(fixes).points, ...route.provisional().points];
  return extendTrack(EMPTY_TRACK, points, Infinity);
}
const within = (actual: number | undefined, expected: number, off: number) =>
  expect(Math.abs((actual ?? NaN) - expected)).toBeLessThanOrEqual(off);

beforeEach(() => {
  choose({ id: 7, startedAt: recorded([hike(1)]).recording.startedAt }, undefined);
  mockSettings.clear();
});

const HIKE = 900 * 1.4;
const DRIVE = 300 * 40 * MPH;
/** Metres: 2 % of the hike, to which KFA is held (ADR-1099), and a minute of it at each boundary. */
const slack = (boundaries: number) => 0.02 * HIKE + boundaries * 60;

test.each([
  ['a hike and the drive home', [hike(15), drive(5)], 1],
  ['a drive and a hike', [drive(5), hike(15)], 1],
  ['a hike between two drives', [drive(5), hike(15), drive(5)], 2],
])('%s: the numbers are those of the hike', async (_, legs, rides) => {
  const { source, view, received } = recorded(legs);
  const shown = await view();
  expect(shown.kind).toBe('partOnFoot');
  within(shown.track.distance, HIKE, slack(rides));
  within(shown.duration, 15 * MINUTE, rides * MINUTE);
  expect(shown.rides).toHaveLength(rides);
  for (const { track, duration } of shown.rides) {
    // Each boundary within a minute, at the speed of the drive.
    within(track.distance, DRIVE, 0.01 * DRIVE + 60 * 40 * MPH);
    within(duration, 5 * MINUTE, MINUTE);
  }
  const ridden = shown.rides.reduce((sum, { track }) => sum + track.distance, 0);
  expect(shown.received.distance + ridden).toBeCloseTo(received.distance, 6);

  // The list has the same numbers, and says of what.
  const summary = await summarize(source, 7);
  expect(summary?.distance).toBeCloseTo(shown.track.distance, 6);
  expect(summary?.duration).toBe(Math.round(shown.duration));
  expect(summary && noteOf(summary)).toBe('partOnFoot');
});

test('a recording that goes on without a position after the ride adds nothing to the hike', async () => {
  const shown = await recorded([hike(15), drive(5)], 180 * MINUTE).view();
  within(shown.duration, 15 * MINUTE, MINUTE);
  within(shown.rides[0]?.duration, 5 * MINUTE, MINUTE);
});

test('without a ride the route is the one it always was', async () => {
  const { fixes, source, view, recording } = recorded([hike(15)], MINUTE);
  const shown = await view();
  const whole = judged(fixes);
  expect(shown.kind).toBe('onFoot');
  expect(shown.track.stretches).toEqual(whole.stretches);
  expect(shown.track.distance).toBeCloseTo(whole.distance, 6);
  expect(shown.duration).toBe((recording.endedAt ?? 0) - recording.startedAt);
  expect(shown.rides).toEqual([]);
  const summary = await summarize(source, 7);
  expect(summary?.version).toBe(currentVersion());
  expect(summary?.distance).toBeCloseTo(whole.distance, 6);
});

test('hikes without a reliable route do not make a ride known', async () => {
  const { recording, source, fixes } = recorded([hike(20), drive(5)]);
  // Slides 1.8 km away in 150 s and back, again and again, with a low measured speed.
  const bad = fixes.map((fix, i) =>
    i < 1190 ? { ...fix, lat: fix.lat + (12 * Math.min(i % 300, 300 - (i % 300))) / 111_200 } : fix,
  );
  const flawed = {
    ...source,
    fixes: async (_: number, from: number) => bad.slice(from, from + 700),
  };
  const shown = await read(flawed, recording, undefined);
  const view = shown && (await viewOf(flawed, shown, undefined));
  expect(shown?.travel.fast).toHaveLength(1);
  expect(view).toMatchObject({ kind: 'unreliable', rides: [] });
  expect(view?.track).toBe(shown?.received);
  const summary = await summarize(flawed, 7);
  expect(summary?.distance).toBeCloseTo(shown?.received.distance ?? NaN, 6);
  expect(summary && noteOf(summary)).toBeUndefined();
});

describe('the user has the last word', () => {
  const { fixes, recording, source, view, received } = recorded([hike(15), drive(5)]);
  const inList = async () => {
    const summary = await summarize(source, 7);
    if (!summary) throw new Error('no summary');
    const { id, startedAt, endedAt = 0 } = recording;
    return { summary, finished: { id, startedAt, endedAt, summary } };
  };

  test('that all of it was on foot', async () => {
    const { finished: before } = await inList();
    expect(isCurrent(before)).toBe(true);
    choose(recording, 'onFoot');
    // The list calculates again.
    expect(isCurrent(before)).toBe(false);
    const shown = await view();
    expect(shown.kind).toBe('onFoot');
    expect(shown.track.stretches).toEqual(judged(fixes).stretches);
    expect(shown.duration).toBe((recording.endedAt ?? 0) - recording.startedAt);
    const { summary, finished } = await inList();
    expect(summary.distance).toBeCloseTo(shown.track.distance, 6);
    expect([noteOf(summary), isCurrent(finished)]).toEqual([undefined, true]);
  });

  test('that it is to be shown as recorded', async () => {
    choose(recording, 'asRecorded');
    const shown = await view();
    expect([shown.kind, shown.rides]).toEqual(['asRecorded', []]);
    expect(shown.track).toEqual(received);
    const { summary, finished } = await inList();
    expect(summary.distance).toBeCloseTo(received.distance, 6);
    expect([noteOf(summary), isCurrent(finished)]).toEqual(['asRecorded', true]);
    choose(recording, undefined);
    expect(isCurrent(finished)).toBe(false);
    expect((await view()).kind).toBe('partOnFoot');
  });

  test('and it is kept when the app ends, for this recording only', () => {
    choose(recording, 'asRecorded');
    choose({ id: 8, startedAt: 5 }, 'onFoot');
    choose({ id: 8, startedAt: 5 }, undefined);
    jest.isolateModules(() => {
      const again: typeof import('../src/history/choice') =
        jest.requireActual('../src/history/choice');
      expect(again.choiceOf(recording)).toBe('asRecorded');
      expect(again.choiceOf({ ...recording, startedAt: 5 })).toBeUndefined();
      expect(again.choiceOf({ id: 8, startedAt: 5 })).toBeUndefined();
    });
  });

  test('a file with it that is damaged is as good as none', () => {
    mockSettings.set('on-foot', 'x\n7 \n7 5 never\n7 6 onFoot');
    jest.isolateModules(() => {
      const again: typeof import('../src/history/choice') =
        jest.requireActual('../src/history/choice');
      expect(again.choiceOf({ id: 7, startedAt: 5 })).toBeUndefined();
      expect(again.choiceOf({ id: 7, startedAt: 6 })).toBe('onFoot');
    });
  });

  test('nothing is said of a recording at first', () => {
    expect(choiceOf(recording)).toBeUndefined();
  });
});
