import { distance } from './distance.ts';
import { Judge, type Judgement, type SegmentedFix } from './judge.ts';
import type { LatLon } from './latlon.ts';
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
}

interface EditedPart extends Pick<JudgedPart, 'leftOut' | 'moved'> {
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

  constructor(maxGap: number) {
    this.#maxGap = maxGap;
  }

  clone(): Editor {
    const copy = new Editor(this.#maxGap);
    copy.#segment = this.#segment;
    copy.#last = this.#last;
    copy.#skipped = this.#skipped.slice();
    return copy;
  }

  edit(fixes: readonly SegmentedFix[], judgements: readonly Judgement[]): EditedPart {
    const points: RoutePoint[] = [];
    const leftOut: SegmentedFix[] = [];
    const moved: SegmentedFix[] = [];
    for (const [i, fix] of fixes.entries()) {
      const { verdict, reason, position, jump, altitude: judged } = judgements[i] as Judgement;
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
    return { points, leftOut, moved };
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
    return { points: this.#smoother.add(points), ...rest };
  }

  /** What is still open, as it stands now. */
  provisional(): JudgedPart {
    const { points, ...rest } = this.#editor.clone().edit(this.#open, this.#judge.provisional());
    const smoother = this.#smoother.clone();
    return { points: smoother.add(points).concat(smoother.end()), ...rest };
  }
}
