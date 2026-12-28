import { describe, expect, test } from 'vitest';
import {
  applyJudgements,
  distance,
  extendTrack,
  EMPTY_TRACK,
  FASTEST,
  Judge,
  judgeFixes,
  type Judgement,
  type SegmentedFix,
} from '../src/index.ts';
import {
  CASES,
  everySecond,
  hindsight,
  judged,
  makeTrial,
  meanScore,
  random,
  sliding,
  uneven,
  untouched,
} from './flaky.ts';
import { fix, START_TIME } from './track.ts';

const named = (name: string) => {
  const found = CASES.find((one) => one.name === name);
  if (!found) throw new Error(`no case ${name}`);
  return found;
};
const at = (seconds: number, metres: number, segment = 1): SegmentedFix => ({
  ...fix(seconds, metres),
  segment,
});
const walk = (from: number, to: number, segment = 1) =>
  Array.from({ length: to - from }, (_, i) => at(from + i, (from + i) * 1.4, segment));
const verdicts = (judgements: readonly Judgement[]) => judgements.map(({ verdict }) => verdict);

describe('a route without errors is unchanged', () => {
  test.each(['clean run', 'clean switchbacks', 'walk, run, walk', 'tunnel of 2 min'])(
    '%s',
    (name) => {
      for (const rate of [everySecond, uneven]) {
        for (let seed = 1; seed <= 5; seed++) {
          const { fixes } = makeTrial(named(name), seed, rate);
          expect(judgeFixes(fixes)).toEqual(fixes.map(() => ({ verdict: 'kept' })));
        }
      }
    },
  );

  test('a sprint of 15 s in a walk, with a fix a second', () => {
    for (let seed = 1; seed <= 5; seed++) {
      const { fixes } = makeTrial(named('sprint of 15 s'), seed, everySecond);
      expect(new Set(verdicts(judgeFixes(fixes)))).toEqual(new Set(['kept']));
    }
  });
});

describe('errors are found', () => {
  // The share of wrong fixes caught, of good ones touched, and by how much the
  // distance is off, against the true route. Lower than what was measured
  // (ADR-1074), so that they fail only when the method gets worse.
  test.each([
    ['single jumps', 0.99, 0.005, 0.01],
    ['groups of 2 to 10', 0.98, 0.005, 0.01],
    ['groups of 11 to 30', 0.9, 0.02, 0.05],
    ['bad start', 0.9, 0.01, 0.08],
    ['start under a roof', 0.4, 0.02, 0.06],
    ['through buildings', 0.4, 0.02, 0.06],
    ['slide, then catching up', 0.85, 0.01, 0.08],
    ['several leaps', 0.93, 0.01, 0.05],
    ['altitude spikes', 0.95, 0.005, 0.01],
    ['repeated times', 0.99, 0.005, 0.01],
    ['shifted times', 0.99, 0.005, 0.01],
  ])('%s', (name, caught, touched, off) => {
    for (const rate of [everySecond, uneven]) {
      const score = meanScore(named(name), rate, judged);
      expect(score.caught).toBeGreaterThanOrEqual(caught);
      expect(score.touched).toBeLessThanOrEqual(touched);
      expect(score.distance).toBeLessThanOrEqual(off);
      expect(score.climb).toBeLessThanOrEqual(30);
    }
  });

  // The share caught counts only fixes more than 15 m off, few of them at such a start.
  test('settling start', () => {
    const raw = meanScore(named('settling start'), everySecond, untouched);
    const simple = meanScore(named('settling start'), everySecond, hindsight);
    const score = meanScore(named('settling start'), everySecond, judged);
    expect(raw.distance).toBeGreaterThan(0.2);
    expect(score.distance).toBeLessThan(0.07);
    expect(score.distance).toBeLessThan(simple.distance);
    expect(score.error).toBeLessThan(simple.error);
  });

  test.each(['start under a roof', 'through buildings', 'settling start'])(
    'whatever accuracy is reported: %s',
    (name) => {
      for (let seed = 1; seed <= 5; seed++) {
        const { fixes, wrong } = makeTrial(named(name), seed, everySecond);
        const without = fixes.map((one) => {
          const { time, lat, lon, altitude, segment } = one;
          return { time, lat, lon, segment, ...(altitude !== undefined && { altitude }) };
        });
        // The receiver says that all is well.
        expect(judgeFixes(fixes)).toEqual(judgeFixes(without));
        const honest = fixes.map((one, i) => (wrong[i] ? { ...one, accuracy: 100 } : one));
        const used = (judgements: readonly Judgement[]) =>
          judgements.filter(({ verdict }, i) => wrong[i] && verdict === 'kept').length;
        expect(used(judgeFixes(honest))).toBeLessThanOrEqual(used(judgeFixes(without)));
      }
    },
  );

  test('nobody leaps into or out of a rest', () => {
    for (const rate of [everySecond, uneven]) {
      for (let seed = 1; seed <= 10; seed++) {
        const { fixes } = makeTrial(named('drift at rest'), seed, rate);
        const route = applyJudgements(fixes, judgeFixes(fixes));
        for (const [i, to] of route.entries()) {
          const from = route[i - 1];
          if (from) expect(distance(from, to) / (to.time - from.time)).toBeLessThan(FASTEST / 1000);
        }
      }
    }
  });

  test('drift at rest adds little to the distance', () => {
    for (const rate of [everySecond, uneven]) {
      const score = meanScore(named('drift at rest'), rate, judged);
      const raw = meanScore(named('drift at rest'), rate, untouched);
      expect(raw.distance).toBeGreaterThan(0.1);
      expect(score.distance).toBeLessThan(0.05);
      expect(score.error).toBeLessThan(raw.error);
    }
  });

  test.each(['groups of 11 to 30', 'slide, then catching up', 'slide that gathers speed'])(
    'more of them than by the longest chain at 8 mph: %s',
    (name) => {
      for (const rate of [everySecond, uneven]) {
        const simple = meanScore(named(name), rate, hindsight, 1, 10);
        const score = meanScore(named(name), rate, judged, 1, 10);
        expect(score.caught).toBeGreaterThanOrEqual(simple.caught);
        expect(score.distance).toBeLessThanOrEqual(simple.distance);
      }
    },
  );
});

describe('one fix after the other gives the same as all at once', () => {
  test.each(CASES.map(({ name }) => name))('%s', (name) => {
    const next = random(7);
    const { fixes } = makeTrial(named(name), 3, everySecond);
    const judge = new Judge();
    const final: Judgement[] = [];
    for (let i = 0; i < fixes.length;) {
      const size = 1 + Math.floor(next() * 200);
      final.push(...judge.add(fixes.slice(i, i + size)));
      i += size;
      expect([...final, ...judge.provisional()]).toEqual(judgeFixes(fixes.slice(0, i)));
    }
    // A recording of a few minutes can stay provisional to its end.
    if (fixes.length > 1000) expect(final.length).toBeGreaterThan(0);
  });
});

describe('positions that slide away and back from the start (#178)', () => {
  test.each([1, 7, 400])('have one judgement each, %s fixes at a time', (size) => {
    const { fixes } = sliding(1800);
    const all = judgeFixes(fixes);
    expect(all).toHaveLength(fixes.length);
    const judge = new Judge();
    const final: Judgement[] = [];
    for (let i = 0; i < fixes.length; i += size) final.push(...judge.add(fixes.slice(i, i + size)));
    expect([...final, ...judge.provisional()]).toEqual(all);
  });

  test('at any length', () => {
    for (let seconds = 150; seconds <= 1800; seconds += 50) {
      expect(judgeFixes(sliding(seconds).fixes)).toHaveLength(seconds);
    }
  });

  test('do not spoil what follows them', () => {
    const judgements = judgeFixes(sliding(1800, 300).fixes);
    expect(judgements).toHaveLength(1800);
    expect(new Set(verdicts(judgements.slice(360)))).toEqual(new Set(['kept']));
  });
});

test('every fix has a judgement, whatever is in it', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const next = random(seed);
    const step = 10 ** (-5 + 3 * next());
    let [time, lat, segment] = [START_TIME, 43, 1];
    const fixes = Array.from({ length: Math.floor(next() * 700) }, (): SegmentedFix => {
      time += next() < 0.05 ? 0 : next() < 0.02 ? -5000 : 1000 * Math.ceil(next() * 5);
      lat += (next() - 0.5) * step;
      if (next() < 0.003) segment++;
      return {
        time: next() < 0.01 ? NaN : time,
        lat: next() < 0.01 ? 91 : lat + (next() < 0.1 ? 0.05 * next() : 0),
        lon: next() < 0.01 ? Infinity : -89.7,
        accuracy: next() < 0.01 ? NaN : 200 * next(),
        altitude: next() < 0.01 ? Infinity : 300 * next(),
        segment,
      };
    });
    expect(judgeFixes(fixes)).toHaveLength(fixes.length);
  }
});

test('judgements become final, also when nothing makes sense', () => {
  const next = random(5);
  const judge = new Judge();
  let open = 0;
  for (let i = 0; i < 6000; i++) {
    open += 1 - judge.add([{ ...at(i, 0), lat: 43 + next(), lon: -89 + next() }]).length;
    expect(open).toBeLessThan(2000);
  }
});

test('the fixes are not changed', () => {
  const { fixes } = makeTrial(named('several leaps'), 1, everySecond);
  const copy = structuredClone(fixes);
  judgeFixes(fixes.map((one) => Object.freeze(one)));
  expect(fixes).toEqual(copy);
});

test('no accuracy, or a good one for a wrong fix, does not hide it', () => {
  const { fixes, wrong } = makeTrial(named('groups of 2 to 10'), 2, everySecond);
  const without = fixes.map((one) => {
    const { time, lat, lon, segment } = one;
    return { time, lat, lon, segment };
  });
  const lying = fixes.map((one, i) => ({ ...one, accuracy: wrong[i] ? 1 : 12 }));
  for (const version of [without, lying]) {
    expect(judgeFixes(version).map(({ verdict }) => verdict !== 'kept')).toEqual(wrong);
  }
});

test('a wrong fix is moved between its neighbours, by its time', () => {
  const fixes = walk(0, 100);
  const jumped = fixes.map((one, i) => (i === 50 ? { ...one, lat: one.lat + 0.01 } : one));
  const judgement = judgeFixes(jumped)[50];
  expect(judgement).toMatchObject({ verdict: 'moved', reason: 'speed' });
  const real = fixes[50] as SegmentedFix;
  expect(distance(judgement?.position as SegmentedFix, real)).toBeLessThan(0.01);
});

test('newest fixes are provisional: a jump is confirmed by what follows', () => {
  const away = (one: SegmentedFix) => ({ ...one, lat: one.lat + 0.02 });
  const judge = new Judge();
  judge.add(walk(0, 200));
  judge.add(walk(200, 210).map(away));
  expect(verdicts(judge.provisional()).slice(-10)).toEqual(Array(10).fill('leftOut'));
  judge.add(walk(210, 400).map(away));
  const later = judge.provisional();
  expect(verdicts(later).slice(-200)).toEqual(Array(200).fill('kept'));
  // The way there is still unexplained, so nothing connects the two.
  expect(later.at(-200)).toEqual({ verdict: 'kept', jump: true });
});

test('segments are judged apart, and stay apart', () => {
  const far = walk(300, 400, 2).map((one) => ({ ...one, lat: one.lat + 1 }));
  const fixes = [...walk(0, 100), ...far];
  const judgements = judgeFixes(fixes);
  expect(new Set(verdicts(judgements))).toEqual(new Set(['kept']));
  const { stretches } = extendTrack(EMPTY_TRACK, applyJudgements(fixes, judgements));
  expect(stretches.map((stretch) => stretch.length)).toEqual([100, 100]);
});

test('a fix without a position or a time is left out as invalid', () => {
  const fixes = walk(0, 60);
  fixes[20] = { ...at(20, 28), lat: NaN };
  fixes[30] = { ...at(30, 42), time: NaN };
  const judgements = judgeFixes(fixes);
  expect(judgements.flatMap(({ verdict }, i) => (verdict === 'kept' ? [] : [i]))).toEqual([20, 30]);
  expect(judgements[20]).toEqual({ verdict: 'leftOut', reason: 'invalid' });
  expect(judgeFixes([])).toEqual([]);
});

test('a time that does not fit is given as the reason', () => {
  const fixes = walk(0, 60);
  fixes[20] = at(500, 28);
  expect(judgeFixes(fixes)[20]).toMatchObject({ verdict: 'leftOut', reason: 'time' });
});

test('the 180th meridian is no jump', () => {
  // 1.5 m a second at the equator.
  const fixes = Array.from({ length: 200 }, (_, i) => {
    const lon = 179.9987 + i * 1.35e-5;
    return { time: i * 1000, lat: 0, lon: lon > 180 ? lon - 360 : lon, segment: 1 };
  });
  const wrong = fixes.map((one, i) => (i === 97 ? { ...one, lat: 1 } : one));
  const judgements = judgeFixes(wrong);
  expect(judgements.filter(({ verdict }) => verdict !== 'kept')).toHaveLength(1);
  expect(
    distance(judgements[97]?.position as SegmentedFix, fixes[97] as SegmentedFix),
  ).toBeLessThan(0.01);
});

test('the judged route has the estimates and nothing that was left out', () => {
  const fixes: SegmentedFix[] = walk(0, 100).map((one) => ({ ...one, altitude: 300 }));
  fixes[40] = { ...(fixes[40] as SegmentedFix), altitude: 900 };
  fixes[50] = { ...(fixes[50] as SegmentedFix), lat: 44 };
  fixes[60] = { ...(fixes[60] as SegmentedFix), lat: NaN };
  const route = applyJudgements(fixes, judgeFixes(fixes));
  expect(route).toHaveLength(99);
  expect(new Set(route.map(({ altitude }) => altitude))).toEqual(new Set([300]));
  expect(route.map(({ segment }) => segment)).toEqual(Array(99).fill(1));
});
