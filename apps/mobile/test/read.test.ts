import { EMPTY_TRACK, extendTrack } from '@mkfa/core';
import { CASES, everySecond, makeTrial } from '../../../packages/core/test/flaky';
import {
  makeWalk,
  PATHS,
  WOBBLES,
  type Path,
  type Wobble,
} from '../../../packages/core/test/wobble';
import type { Fix, Recording } from '../modules/recorder';
import { createExamples } from '../src/history/examples';
import { summarize } from '../src/history/summary';
import { read, type Shown } from '../src/record/read';

/** A made-up walk whose true length is known, with errors of a receiver. */
const trial = (name: string) => {
  const found = CASES.find((one) => one.name === name);
  if (!found) throw new Error(`no case ${name}`);
  const { fixes, metres, wrong } = makeTrial(found, 3, everySecond);
  return { fixes: fixes.map((fix, i): Fix => ({ ...fix, id: i + 1 })), metres, wrong };
};
const recordingOf = (fixes: readonly Fix[]): Recording => {
  const [startedAt = 0, endedAt = 0] = [fixes[0]?.time, fixes.at(-1)?.time];
  return { id: 1, startedAt, endedAt, segments: [{ id: 1, cause: 'START', startedAt, endedAt }] };
};
/** Has only the first `count()` fixes yet, and gives so many at a time. */
const sourceOf = (fixes: readonly Fix[], page: number, count = () => fixes.length) => ({
  ...createExamples(),
  find: async () => recordingOf(fixes),
  fixes: jest.fn(async (_: number, after: number) =>
    fixes.slice(0, count()).slice(after, after + page),
  ),
});
const numbersOf = ({ track, received, leftOut, moved, fixes, last }: Shown) => ({
  ...{ track, received, leftOut, moved, fixes, last },
});

test.each(['groups of 2 to 10', 'several leaps', 'drift at rest'])(
  'the judged route is nearer to the true length: %s',
  async (name) => {
    const { fixes, metres } = trial(name);
    const recording = recordingOf(fixes);
    const shown = await read(sourceOf(fixes, 2000), recording, undefined);
    if (!shown) throw new Error('not read');
    const raw = extendTrack(EMPTY_TRACK, fixes);
    const off = Math.abs(raw.distance - metres);
    expect(off).toBeGreaterThan(metres * 0.4);
    expect(Math.abs(shown.track.distance - metres)).toBeLessThan(off / 5);
    expect(shown.received).toEqual(raw);
    expect(shown.fixes).toBe(fixes.length);
    // The list has the same number.
    const summary = await summarize(sourceOf(fixes, 700), 1);
    expect(summary?.distance).toBeCloseTo(shown.track.distance, 6);
  },
);

test('without a reliable route the list has the received distance too', async () => {
  const [path] = PATHS as [Path];
  // Slides 1.8 km away in 150 s and back, again and again.
  const fixes = makeWalk(path, WOBBLES[0] as Wobble, 1).fixes.map((fix, i): Fix => ({
    ...fix,
    id: i + 1,
    lat: fix.lat + (12 * Math.min(i % 300, 300 - (i % 300))) / 111_200,
  }));
  const shown = await read(sourceOf(fixes, 400), recordingOf(fixes), undefined);
  expect(shown?.unreliable).toBe(true);
  const summary = await summarize(sourceOf(fixes, 700), 1);
  expect(summary?.distance).toBeCloseTo(extendTrack(EMPTY_TRACK, fixes).distance, 6);
});

test('wobble does not make the route longer', async () => {
  const [path] = PATHS as [Path];
  const wobble = WOBBLES.find(({ name }) => name === 'wobbly') as Wobble;
  const { fixes: made, metres } = makeWalk(path, wobble, 1);
  const fixes = made.map((fix, i): Fix => ({ ...fix, id: i + 1 }));
  const shown = await read(sourceOf(fixes, 400), recordingOf(fixes), undefined);
  if (!shown) throw new Error('not read');
  const off = shown.received.distance - metres;
  expect(off).toBeGreaterThan(metres * 0.05);
  expect(Math.abs(shown.track.distance - metres)).toBeLessThan(off / 2);
  // It is no correction of single points.
  expect([shown.leftOut, shown.moved]).toEqual([[], []]);
});

test('the fixes that are marked are the wrong ones', async () => {
  const { fixes, wrong } = trial('groups of 2 to 10');
  const shown = await read(sourceOf(fixes, 2000), recordingOf(fixes), undefined);
  const marked = new Set([...(shown?.leftOut ?? []), ...(shown?.moved ?? [])]);
  expect(marked).toEqual(new Set(fixes.filter((_, i) => wrong[i])));
});

test('while it is recorded the end may change, and it ends as if read at once', async () => {
  const { fixes } = trial('several leaps');
  const recording = recordingOf(fixes);
  let count = 0;
  const source = sourceOf(fixes, 90, () => count);
  let shown: Shown | undefined;
  while (count < fixes.length) {
    count += 37;
    shown = await read(source, recording, shown);
  }
  const once = await read(sourceOf(fixes, 2000), recording, undefined);
  if (!shown || !once) throw new Error('not read');
  const [parts, whole] = [numbersOf(shown), numbersOf(once)];
  // The same sum in another order.
  expect(parts.track.distance).toBeCloseTo(whole.track.distance, 6);
  expect(parts.track.stretches).toEqual(whole.track.stretches);
  expect({ ...parts, track: null, received: null }).toEqual({
    ...{ ...whole, track: null, received: null },
  });
  expect((await read(source, recording, shown))?.track).toBe(shown.track);
});

test('a failure between two pages costs and repeats nothing', async () => {
  const { fixes } = trial('single jumps');
  const recording = recordingOf(fixes);
  let count = 100;
  const source = sourceOf(fixes, 100, () => count);
  const before = await read(source, recording, undefined);
  count = fixes.length;
  source.fixes.mockImplementationOnce(source.fixes.getMockImplementation() as never);
  source.fixes.mockRejectedValueOnce(new Error('busy'));
  await expect(read(source, recording, before)).rejects.toThrow('busy');
  const after = await read(source, recording, before);
  const once = await read(sourceOf(fixes, 100), recording, undefined);
  expect(after?.fixes).toBe(fixes.length);
  expect(after && numbersOf(after)).toEqual(once && numbersOf(once));
});

test('stops between two pages', async () => {
  const { fixes } = trial('clean walk');
  const source = sourceOf(fixes, 100);
  const stopped = () => source.fixes.mock.calls.length === 2;
  expect(await read(source, recordingOf(fixes), undefined, stopped)).toBeUndefined();
  expect(source.fixes).toHaveBeenCalledTimes(2);
});
