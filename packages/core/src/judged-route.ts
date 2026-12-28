import { type Run, RunFinder } from './clean-up.ts';
import { distance } from './distance.ts';
import { Judge, type Judgement, type SegmentedFix } from './judge.ts';
import { isValidLatLon, type LatLon } from './latlon.ts';
import { type RoutePoint, Smoother } from './smooth.ts';
import { MAX_GAP_MS, type SegmentedPoint } from './track.ts';

/** Metres; a fix that is moved by less is not counted as moved. */
const UNMOVED = 0.01;

/** Consecutive fixes as judged. */
export interface JudgedPart {
  /**
   * Without the fixes left out, and with the estimates in place of what is
   * wrong. Points of one segment belong together, whatever the time between them.
   */
  readonly points: readonly SegmentedPoint[];
  /** The fixes that are not in use as they are, as received. */
  readonly leftOut: readonly SegmentedFix[];
  readonly moved: readonly SegmentedFix[];
  /** Those of both that nobody on foot could have reached, in runs that are over (ADR-1153). */
  readonly runs: readonly Run[];
}

/** Milliseconds of fixes in use without a gap that are a route, however many others are left out. */
const ROUTE_MS = 300_000;

/** How much of a recording is in use. */
class Use {
  /** Fixes with a position and a time of their own: others say nothing about the way. */
  #valid = 0;
  #time: number | undefined;
  #used = 0;
  /** Milliseconds of the longest part without a gap, and where the newest one began and ends. */
  #longest = 0;
  #start: SegmentedPoint | undefined;
  #last: SegmentedPoint | undefined;

  clone(): Use {
    const copy = new Use();
    copy.#valid = this.#valid;
    copy.#time = this.#time;
    copy.#used = this.#used;
    copy.#longest = this.#longest;
    copy.#start = this.#start;
    copy.#last = this.#last;
    return copy;
  }

  receive(fixes: readonly SegmentedFix[]): void {
    for (const fix of fixes) {
      if (!isValidLatLon(fix) || !Number.isFinite(fix.time) || fix.time === this.#time) continue;
      this.#time = fix.time;
      this.#valid++;
    }
  }

  add(points: readonly RoutePoint[]): void {
    for (const { point } of points) {
      const last = this.#last;
      if (last?.segment !== point.segment || point.time - last.time > MAX_GAP_MS) {
        this.#start = point;
      }
      this.#longest = Math.max(this.#longest, point.time - (this.#start as SegmentedPoint).time);
      this.#last = point;
      this.#used++;
    }
  }

  get unreliable(): boolean {
    return this.#used * 2 < this.#valid && this.#longest < ROUTE_MS;
  }
}

/** What is still open at the end of the fixes so far. */
export interface OpenPart extends JudgedPart {
  /**
   * No route could be worked out: most fixes are left out, and nowhere are they in use for some
   * minutes. What remains of them is nothing that anybody walked (ADR-1178).
   */
  readonly unreliable: boolean;
}

interface EditedPart extends Omit<JudgedPart, 'points'> {
  readonly points: readonly RoutePoint[];
}

/**
 * Puts judgements into effect. A new segment begins with each one received, at
 * each jump, and where no fix was received for more than `maxGap` milliseconds;
 * segments are numbered from 1.
 */
class Editor {
  readonly #maxGap: number;
  #segment = 0;
  /** The last point in use, and the segment in which it was received. */
  #last: { readonly time: number; readonly segment: number } | undefined;
  /** Times of the fixes that were left out since. */
  #skipped: number[] = [];
  #runs = new RunFinder();

  constructor(maxGap: number) {
    this.#maxGap = maxGap;
  }

  clone(): Editor {
    const copy = new Editor(this.#maxGap);
    copy.#segment = this.#segment;
    copy.#last = this.#last;
    copy.#skipped = this.#skipped.slice();
    copy.#runs = this.#runs.clone();
    return copy;
  }

  /** The run that is still open. */
  end(): Run[] {
    const run = this.#runs.end();
    return run ? [run] : [];
  }

  edit(fixes: readonly SegmentedFix[], judgements: readonly Judgement[]): EditedPart {
    const points: RoutePoint[] = [];
    const leftOut: SegmentedFix[] = [];
    const moved: SegmentedFix[] = [];
    const runs: Run[] = [];
    for (const [i, fix] of fixes.entries()) {
      const judgement = judgements[i] as Judgement;
      const { verdict, reason, position, jump, altitude: judged } = judgement;
      const run = this.#runs.add(fix, judgement);
      if (run) runs.push(run);
      const { time } = fix;
      if (verdict === 'leftOut') {
        leftOut.push(fix);
        this.#skipped.push(time);
        continue;
      }
      if (position && isElsewhere(position, fix)) moved.push(fix);
      if (fix.segment !== this.#last?.segment || jump || this.#silent(this.#last.time, time)) {
        this.#segment++;
      }
      this.#last = { time, segment: fix.segment };
      this.#skipped = [];
      const altitude = judged === undefined ? fix.altitude : judged;
      const { lat, lon } = position ?? fix;
      const point: SegmentedPoint = {
        time,
        lat,
        lon,
        ...(verdict === 'kept' && fix.accuracy !== undefined && { accuracy: fix.accuracy }),
        ...(altitude !== undefined && altitude !== null && { altitude }),
        segment: this.#segment,
      };
      points.push({ point, resting: reason === 'rest' });
    }
    return { points, leftOut, moved, runs };
  }

  /** Whether the receiver gave nothing for too long. A fix left out shows that it was running. */
  #silent(from: number, to: number): boolean {
    if (to - from <= this.#maxGap) return false;
    // A wrong time says nothing about the time between the two.
    const times = this.#skipped.filter((time) => time > from && time < to).sort((a, b) => a - b);
    return [...times, to].some((time, i) => time - (times[i - 1] ?? from) > this.#maxGap);
  }
}

const isElsewhere = (position: LatLon, fix: LatLon) => distance(position, fix) >= UNMOVED;

/** The points of a whole recording by its judgements, one for each fix, not smoothed. */
export function applyJudgements(
  fixes: readonly SegmentedFix[],
  judgements: readonly Judgement[],
  maxGap = Infinity,
): readonly SegmentedPoint[] {
  return new Editor(maxGap).edit(fixes, judgements).points.map(({ point }) => point);
}

/** The same, smoothed (ADR-1099): what JudgedRoute gives for all fixes at once. */
export function smoothedRoute(
  fixes: readonly SegmentedFix[],
  judgements: readonly Judgement[],
  maxGap = Infinity,
): readonly SegmentedPoint[] {
  const smoother = new Smoother();
  const final = smoother.add(new Editor(maxGap).edit(fixes, judgements).points);
  return final.concat(smoother.end());
}

/**
 * The judged route of a recording as its fixes come (ADR-1074), smoothed (ADR-1099). All that `add`
 * has returned, followed by `provisional()`, is the route of the fixes so far.
 * The gaps are found here, between received fixes, so `extendTrack` gets
 * Infinity for these points.
 */
export class JudgedRoute {
  readonly #judge = new Judge();
  readonly #editor: Editor;
  readonly #smoother = new Smoother();
  readonly #use = new Use();
  /** Those without a final judgement. */
  #open: SegmentedFix[] = [];

  constructor(maxGap = MAX_GAP_MS) {
    this.#editor = new Editor(maxGap);
  }

  /** What becomes final with these fixes; it never changes again. */
  add(fixes: Iterable<SegmentedFix>): JudgedPart {
    const added = [...fixes];
    const judgements = this.#judge.add(added);
    this.#open = this.#open.concat(added);
    const { points, ...rest } = this.#editor.edit(
      this.#open.splice(0, judgements.length),
      judgements,
    );
    this.#use.receive(added);
    this.#use.add(points);
    return { points: this.#smoother.add(points), ...rest };
  }

  /** What is still open, as it stands now. */
  provisional(): OpenPart {
    const editor = this.#editor.clone();
    const { points, runs, ...rest } = editor.edit(this.#open, this.#judge.provisional());
    const use = this.#use.clone();
    use.add(points);
    const smoother = this.#smoother.clone();
    return {
      points: smoother.add(points).concat(smoother.end()),
      ...rest,
      runs: [...runs, ...editor.end()],
      unreliable: use.unreliable,
    };
  }
}
