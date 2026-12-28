import type { Run } from './clean-up.ts';
import type { SegmentedFix } from './judge.ts';
import { type JudgedPart, JudgedRoute, type OpenPart } from './judged-route.ts';
import { isValidLatLon } from './latlon.ts';
import { EMPTY_TRACK, extendTrack, MAX_GAP_MS, type SegmentedPoint, type Track } from './track.ts';
import type { FastStretch } from './travel.ts';

/** A part of a recording that was made on foot from its beginning to its end, or not at all. */
export interface Part<F extends SegmentedFix = SegmentedFix> {
  readonly onFoot: boolean;
  /** As received. */
  readonly received: Track<F>;
  /** How many fixes it has. */
  readonly fixes: number;
  /** Unix time in milliseconds. A part on foot at an end of the recording is not limited there. */
  readonly from: number;
  readonly to: number;
}

const usable = (fix: SegmentedFix) => isValidLatLon(fix) && Number.isFinite(fix.time);

class Section<F extends SegmentedFix> {
  readonly onFoot: boolean;
  readonly #maxGap: number;
  #received: Track<F> = EMPTY_TRACK;
  #fixes = 0;
  #first: F | undefined;
  #last: F | undefined;

  constructor(onFoot: boolean, maxGap: number) {
    this.onFoot = onFoot;
    this.#maxGap = maxGap;
  }

  add(fixes: readonly F[]): void {
    this.#fixes += fixes.length;
    this.#extend(fixes);
  }

  /** The step to the section that `next` begins is one of the ride, so that no way is lost. */
  join(section: Section<F>, next: F): void {
    const last = this.#last;
    if (last?.segment !== next.segment) return;
    const elapsed = next.time - last.time;
    if (elapsed <= 0 || elapsed > this.#maxGap) return;
    if (this.onFoot) section.#extend([last]);
    else this.#extend([next]);
  }

  part(isFirst: boolean, isLast: boolean): Part<F> {
    return {
      onFoot: this.onFoot,
      received: this.#received,
      fixes: this.#fixes,
      from: this.onFoot && isFirst ? -Infinity : (this.#first?.time ?? NaN),
      to: this.onFoot && isLast ? Infinity : (this.#last?.time ?? NaN),
    };
  }

  #extend(fixes: readonly F[]): void {
    const some = fixes.filter(usable);
    this.#received = extendTrack(this.#received, some, this.#maxGap);
    this.#first ??= some[0];
    this.#last = some.at(-1) ?? this.#last;
  }
}

/**
 * The route of a recording that was made on foot only in parts (ADR-1168): the judged route of each
 * part on foot, judged alone, and the others as received. It takes the same fixes as the
 * `TravelFinder` that found the fast stretches, once that has had all of them, and gives what a
 * `JudgedRoute` gives.
 */
export class DividedRoute<F extends SegmentedFix = SegmentedFix> {
  readonly #fast: readonly FastStretch[];
  readonly #maxGap: number;
  /** The number of the next fix, and how many of the fast stretches are over. */
  #index = 0;
  #over = 0;
  #sections: Section<F>[] = [];
  /** The section before the last one, until that has a valid fix. */
  #before: Section<F> | undefined;
  /** For the part on foot that is open. */
  #route: JudgedRoute;
  /** How many segments the parts before it have, and all so far: each route begins with 1. */
  #offset = 0;
  #segments = 0;
  /** Whether a part on foot that is over has a reliable route. */
  #reliable = false;

  constructor(fast: readonly FastStretch[], maxGap = MAX_GAP_MS) {
    this.#fast = fast;
    this.#maxGap = maxGap;
    this.#route = new JudgedRoute(maxGap);
  }

  /** What becomes final with these fixes. Only those on foot are judged. */
  add(fixes: Iterable<F>): JudgedPart {
    const added = [...fixes];
    const points: SegmentedPoint[] = [];
    const leftOut: SegmentedFix[] = [];
    const moved: SegmentedFix[] = [];
    const runs: Run[] = [];
    const take = (part: JudgedPart) => {
      const numbered = this.#number(part.points);
      this.#segments = numbered.at(-1)?.segment ?? this.#segments;
      points.push(...numbered);
      leftOut.push(...part.leftOut);
      moved.push(...part.moved);
      runs.push(...part.runs);
    };
    for (let from = 0; from < added.length;) {
      while ((this.#fast[this.#over]?.to ?? Infinity) < this.#index) this.#over++;
      const { from: start = Infinity, to = Infinity } = this.#fast[this.#over] ?? {};
      const onFoot = this.#index < start;
      const some = added.slice(from, from + (onFoot ? start : to + 1) - this.#index);
      from += some.length;
      this.#index += some.length;

      const last = this.#sections.at(-1);
      if (last?.onFoot !== onFoot) {
        if (last?.onFoot) {
          take(this.#endOnFoot());
          this.#offset = this.#segments;
        }
        this.#before = last;
        this.#sections.push(new Section(onFoot, this.#maxGap));
      }
      const section = this.#sections.at(-1) as Section<F>;
      const first = some.find(usable);
      if (first) {
        this.#before?.join(section, first);
        this.#before = undefined;
      }
      section.add(some);
      if (onFoot) take(this.#route.add(some));
    }
    return { points, leftOut, moved, runs };
  }

  /** What is still open, as it stands now. */
  provisional(): OpenPart {
    const { points, unreliable, ...rest } = this.#route.provisional();
    const open = this.#sections.at(-1)?.onFoot;
    const none = open ? unreliable : this.#sections.some(({ onFoot }) => onFoot);
    // One part with a route is enough.
    return { points: this.#number(points), ...rest, unreliable: none && !this.#reliable };
  }

  /** In their order, as if the recording ended here. */
  get parts(): readonly Part<F>[] {
    const end = this.#sections.length - 1;
    return this.#sections.map((section, i) => section.part(i === 0, i === end));
  }

  /** The part on foot is over, so all of it is final. */
  #endOnFoot(): JudgedPart {
    const last = this.#route.provisional();
    if (!last.unreliable) this.#reliable = true;
    this.#route = new JudgedRoute(this.#maxGap);
    return last;
  }

  #number(points: readonly SegmentedPoint[]): SegmentedPoint[] {
    return points.map((point) => ({ ...point, segment: this.#offset + point.segment }));
  }
}
