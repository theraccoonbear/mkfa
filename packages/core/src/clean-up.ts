import { distance } from './distance.ts';
import type { Judgement, SegmentedFix } from './judge.ts';
import { MAX_GAP_MS, type SegmentedPoint, type Track } from './track.ts';
import { FAST, LASTING } from './travel.ts';

// What the judgement took out of a route on foot, for the card of ADR-1153. All of it is measured
// on the fixes as received, and nothing across a gap or a pause.

/** Metres per second between two fixes that nobody needs explained as an error: 50 mph. */
const NOTABLE = 22.352;
/**
 * Seconds that a leg takes at least to have a speed. An ordinary error of 10 m in half a second is
 * 20 m/s, still below what is notable; in less time it would pass for a leap.
 */
const SHORTEST = 0.5;
/** Seconds of the route that tell the pace beside a run, and how many of them there have to be. */
const PACE_OVER = 10;
const PACE_LEAST = 5;
/** Milliseconds by which the boundary of a ride can be wrong (ADR-1168). */
const NEAR_RIDE = 60_000;
/** Metres per second squared: standard gravity. */
const GRAVITY = 9.80665;

/** Fixes in a row that are out of use because nobody on foot was there at that time. */
export interface Run {
  /** The fixes in use around them, as received. Missing at an end, a pause, a gap and a jump. */
  readonly before?: SegmentedFix;
  readonly fixes: readonly SegmentedFix[];
  readonly after?: SegmentedFix;
}

/** Finds the runs in fixes and their judgements, given in the order they were recorded. */
export class RunFinder {
  #before: SegmentedFix | undefined;
  #fixes: SegmentedFix[] = [];
  #last: SegmentedFix | undefined;

  clone(): RunFinder {
    const copy = new RunFinder();
    copy.#before = this.#before;
    copy.#fixes = this.#fixes.slice();
    copy.#last = this.#last;
    return copy;
  }

  /** The run that is over with this fix, if any. */
  add(fix: SegmentedFix, { verdict, reason, jump }: Judgement): Run | undefined {
    // These have no place or no time of their own.
    if (reason === 'invalid' || reason === 'time') return undefined;
    const last = this.#last;
    this.#last = fix;
    let over: Run | undefined;
    if (last && (last.segment !== fix.segment || fix.time - last.time > MAX_GAP_MS)) {
      over = this.end();
    }
    if (verdict !== 'kept' && reason !== 'rest') {
      this.#fixes.push(fix);
      return over;
    }
    // After a jump nobody knows which of the two places was the right one.
    over ??= this.#close(jump ? undefined : fix);
    this.#before = fix;
    return over;
  }

  /** The one that is still open. */
  end(): Run | undefined {
    const run = this.#close();
    this.#before = undefined;
    return run;
  }

  #close(after?: SegmentedFix): Run | undefined {
    const fixes = this.#fixes;
    if (fixes.length === 0) return undefined;
    this.#fixes = [];
    return { ...(this.#before && { before: this.#before }), fixes, ...(after && { after }) };
  }
}

/** The fastest leg between two fixes of a run. */
export interface Worst {
  readonly metres: number;
  readonly seconds: number;
  /** Metres per second: the one over the other. */
  readonly speed: number;
  /** Unix time in milliseconds at which its run begins, and how long that lasts. */
  readonly since: number;
  readonly lasting: number;
  /** Metres per second on the judged route right before and after the run, where they are known. */
  readonly before?: number;
  readonly after?: number;
  /**
   * Of the gentlest trip over that leg which begins and ends at the higher one of those two: its
   * highest speed, and its acceleration as a multiple of standard gravity.
   */
  readonly gentlest?: { readonly peak: number; readonly gravities: number };
}

export interface CleanUp {
  /** How many fixes the notable runs have. */
  readonly points: number;
  /** Metres by which those runs make the received line longer. */
  readonly distance: number;
  readonly worst: Worst;
}

/**
 * Undefined when nothing notable was taken out. The `track` is the judged route, and `times` are
 * when it was on foot: where one of them ends inside the recording, a ride begins or ends.
 */
export function cleanUp(
  runs: readonly Run[],
  track: Track,
  times: readonly (readonly [from: number, to: number])[] = [[-Infinity, Infinity]],
): CleanUp | undefined {
  let points = 0;
  let metres = 0;
  let worst: { readonly run: Run; readonly leg: Leg } | undefined;
  for (const run of runs) {
    if (mayBeRide(run, times)) continue;
    const { fastest, length } = measure(run);
    if (!fastest || fastest.speed < NOTABLE) continue;
    points += run.fixes.length;
    const { before, after } = run;
    metres += Math.max(0, length - (before && after ? distance(before, after) : 0));
    if (!worst || fastest.speed > worst.leg.speed) worst = { run, leg: fastest };
  }
  return worst && { points, distance: metres, worst: describe(worst.run, worst.leg, track) };
}

type Leg = Pick<Worst, 'metres' | 'seconds' | 'speed'>;

const firstOf = ({ before, fixes }: Run) => before ?? (fixes[0] as SegmentedFix);
const lastOf = ({ fixes, after }: Run) => after ?? (fixes.at(-1) as SegmentedFix);

/** A fast leg can be real: a ride that was too short to be known, or the edge of a known one. */
function mayBeRide(run: Run, times: readonly (readonly [number, number])[]): boolean {
  const [from, to] = [firstOf(run).time, lastOf(run).time];
  if (!times.some(([start, end]) => from >= start + NEAR_RIDE && to <= end - NEAR_RIDE)) {
    return true;
  }
  const measured = run.fixes
    .flatMap(({ speed }) => (speed !== undefined && Number.isFinite(speed) ? [speed] : []))
    .sort((a, b) => a - b);
  const median = measured[Math.floor(measured.length / 2)];
  // Without a measured speed only a slide of the receiver ends that soon.
  return median === undefined ? to - from > LASTING * 1000 : median > FAST;
}

function measure({ before, fixes, after }: Run) {
  const all = [...(before ? [before] : []), ...fixes, ...(after ? [after] : [])];
  let length = 0;
  let fastest: Leg | undefined;
  for (const [i, to] of all.entries()) {
    const from = all[i - 1];
    if (!from) continue;
    const seconds = (to.time - from.time) / 1000;
    if (!(seconds > 0)) continue;
    const metres = distance(from, to);
    length += metres;
    const speed = metres / seconds;
    if (seconds >= SHORTEST && speed > (fastest?.speed ?? 0)) fastest = { metres, seconds, speed };
  }
  return { length, fastest };
}

function describe(run: Run, leg: Leg, track: Track): Worst {
  const since = firstOf(run).time;
  const before = run.before && paceBeside(track, run.before.time, -1);
  const after = run.after && paceBeside(track, run.after.time, 1);
  const pace = Math.max(before ?? -1, after ?? -1);
  return {
    ...leg,
    ...{ since, lasting: lastOf(run).time - since },
    ...(before !== undefined && { before }),
    ...(after !== undefined && { after }),
    ...(pace >= 0 && pace < leg.speed && { gentlest: gentlest(leg, pace) }),
  };
}

/**
 * Speeding up evenly until half of the time is over, then braking in the same way. No other trip of
 * that length in that time, with that speed at both ends, has a smaller greatest acceleration.
 */
const gentlest = ({ speed, seconds }: Leg, pace: number) => ({
  peak: 2 * speed - pace,
  gravities: (4 * (speed - pace)) / seconds / GRAVITY,
});

/** Metres per second along the route up to a point of it, or from there on. */
function paceBeside(track: Track, time: number, direction: 1 | -1): number | undefined {
  for (const stretch of track.stretches) {
    const start = stretch.findIndex((point) => point.time === time);
    if (start < 0) continue;
    let here = stretch[start] as SegmentedPoint;
    let metres = 0;
    for (let i = start + direction; stretch[i]; i += direction) {
      const next = stretch[i] as SegmentedPoint;
      if (Math.abs(next.time - time) > PACE_OVER * 1000) break;
      metres += distance(here, next);
      here = next;
    }
    const seconds = Math.abs(here.time - time) / 1000;
    return seconds >= PACE_LEAST ? metres / seconds : undefined;
  }
  return undefined;
}
