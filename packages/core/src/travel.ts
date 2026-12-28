import { distance } from './distance.ts';
import type { SegmentedFix } from './judge.ts';
import { isValidLatLon, type LatLon } from './latlon.ts';
import type { SegmentedPoint, Track } from './track.ts';

// Which stretches of a recording were not made on foot, so that KFA has no place there
// (ADR-1168). A receiver that goes wrong moves its positions fast, but hardly the speed that it
// measures, so both have to be high. In doubt a stretch was made on foot.

/** Metres per second, above which nobody travels on foot for long: 13.4 mph. */
export const FAST = 6;
/** The same for what is much too fast: 45 mph. */
const MUCH_TOO_FAST = 20.1168;
/** Seconds around a fix over which its speed is judged. */
const AROUND = 60;
/** Seconds at such speeds that make a fast stretch, or one much too fast without a break. */
export const LASTING = 120;
/** The same where no speed was measured, but without a break: a slide of a receiver ends sooner. */
const LASTING_UNMEASURED = 600;
/** Share of the fixes around that need a measured speed, or it does not count. */
const MEASURED_SHARE = 0.4;
/** Degrees between the ways into and out of a fix: no corner, but a slide on its way back. */
const TURNING_BACK = 120;
/** Seconds of slower travel that belong to the fast travel beside them: a traffic light, a station. */
const SLOWER = 300;
/** Seconds over which the highest speed is taken, so that a single wrong one does not count. */
const HIGHEST_OVER = 10;

/** Every number above, for JUDGEMENT_SETTINGS. */
export const TRAVEL_SETTINGS: readonly number[] = [
  ...[FAST, MUCH_TOO_FAST, AROUND, LASTING, LASTING_UNMEASURED],
  ...[MEASURED_SHARE, TURNING_BACK, SLOWER, HIGHEST_OVER],
];

/** Milliseconds on each side of a fix. */
const HALF = AROUND * 500;

/**
 * A part of a recording that was not made on foot. Less than 5 minutes between it and the beginning
 * or the end of the recording belong to it.
 */
export interface FastStretch {
  /** Its first and its last fix, counted from 0 among all that were added. */
  readonly from: number;
  readonly to: number;
  readonly muchTooFast: boolean;
}

export interface Travel {
  /** In their order. */
  readonly fast: readonly FastStretch[];
  /** Whether nothing on foot remains beside them. */
  readonly notOnFoot: boolean;
}

interface Place extends LatLon {
  readonly index: number;
  readonly time: number;
  readonly speed: number | undefined;
}

/** What one fix says: whether it is fast, and much too fast. */
interface Pace {
  readonly fast: boolean;
  readonly much: boolean;
}

interface Found extends FastStretch {
  /** Milliseconds of the recording before it, and until its end. */
  readonly start: number;
  readonly end: number;
  /** Milliseconds of it that were fast, in all or at the longest without a break. */
  readonly lasting: number;
}

const SLOW: Pace = { fast: false, much: false };

/** Puts the fast fixes together. */
class Stretches {
  readonly #least: number;
  readonly #unbroken: boolean;
  #found: Found[] = [];
  #open: Found | undefined;
  /** Milliseconds recorded so far. */
  #clock = 0;
  #last = SLOW;
  /** Milliseconds for which it has been fast, and much too fast. */
  #run = 0;
  #much = 0;

  /** `least`: seconds that a stretch has to be fast, in all or `unbroken`. */
  constructor(least: number, unbroken: boolean) {
    this.#least = least;
    this.#unbroken = unbroken;
  }

  /** `elapsed`: milliseconds since the fix before, 0 when nothing connects the two. */
  add(index: number, elapsed: number, pace: Pace): void {
    const last = this.#last;
    this.#last = pace;
    this.#clock += elapsed;
    this.#run = pace.fast && last.fast ? this.#run + elapsed : 0;
    this.#much = pace.much && last.much && elapsed > 0 ? this.#much + elapsed : 0;
    if (!pace.fast) return;
    const open = this.#open;
    const muchTooFast = this.#much >= LASTING * 1000;
    const end = this.#clock;
    if (open && (last.fast || end - open.end <= SLOWER * 1000)) {
      this.#open = {
        ...open,
        to: index,
        end,
        lasting: this.#unbroken
          ? Math.max(open.lasting, this.#run)
          : open.lasting + (last.fast ? elapsed : 0),
        muchTooFast: open.muchTooFast || muchTooFast,
      };
      return;
    }
    this.#found = this.#all();
    this.#open = { from: index, to: index, start: end, end, lasting: 0, muchTooFast };
  }

  #all(): Found[] {
    const open = this.#open;
    return open && open.lasting >= this.#least * 1000 ? [...this.#found, open] : this.#found;
  }

  /** `count`: how many fixes there are, with those that say nothing. */
  travel(count: number): Travel {
    const all = this.#all();
    const isStart = (one: Found) => one === all[0] && one.start < SLOWER * 1000;
    const isEnd = (one: Found) => one === all.at(-1) && this.#clock - one.end < SLOWER * 1000;
    return {
      fast: all.map((one) => ({
        from: isStart(one) ? 0 : one.from,
        to: isEnd(one) ? count - 1 : one.to,
        muchTooFast: one.muchTooFast,
      })),
      // Between two of them there is always more on foot.
      notOnFoot: all.length === 1 && all.every((one) => isStart(one) && isEnd(one)),
    };
  }

  clone(): Stretches {
    const copy = new Stretches(this.#least, this.#unbroken);
    copy.#found = this.#found;
    copy.#open = this.#open;
    copy.#clock = this.#clock;
    copy.#last = this.#last;
    copy.#run = this.#run;
    copy.#much = this.#much;
    return copy;
  }
}

/** How many fixes of a window have a measured speed, one that is fast, and one much too fast. */
interface Counts {
  known: number;
  fast: number;
  much: number;
}

/**
 * Finds the stretches of a recording that were not made on foot, as its fixes come. They are only
 * read. In pieces they give the same as all at once, and only about a minute of them is held.
 */
export class TravelFinder {
  /** By the speed that was measured, and without one. */
  #measured = new Stretches(LASTING, false);
  #unmeasured = new Stretches(LASTING_UNMEASURED, true);
  #anyMeasured = false;
  #count = 0;
  #segment: number | undefined;
  /** Fixes in the order of time without anything between, from the start of the window on. */
  #places: Place[] = [];
  /** The next one to judge, and the end of its window: the first one behind it. */
  #next = 0;
  #end = 0;
  #counts: Counts = { known: 0, fast: 0, much: 0 };

  add(fixes: Iterable<SegmentedFix>): void {
    for (const { lat, lon, time, speed, segment } of fixes) {
      const index = this.#count++;
      if (!isValidLatLon({ lat, lon }) || !Number.isFinite(time)) continue;
      const last = this.#places.at(-1);
      if (last && segment === this.#segment && time === last.time) continue;
      // Between two segments anything may have happened, and a clock that is set back tells no speed.
      if (last && (segment !== this.#segment || time < last.time)) this.#endPiece();
      this.#segment = segment;
      const known = speed !== undefined && Number.isFinite(speed);
      if (known) this.#anyMeasured = true;
      this.#places.push({ index, lat, lon, time, speed: known ? speed : undefined });
      while (this.#next < this.#places.length && time - this.#at(this.#next).time >= HALF) {
        this.#judge();
      }
    }
  }

  /** What the fixes so far say. */
  travel(): Travel {
    const copy = new TravelFinder();
    copy.#measured = this.#measured.clone();
    copy.#unmeasured = this.#unmeasured.clone();
    copy.#places = this.#places.slice();
    copy.#next = this.#next;
    copy.#end = this.#end;
    copy.#counts = { ...this.#counts };
    copy.#endPiece();
    return (this.#anyMeasured ? copy.#measured : copy.#unmeasured).travel(this.#count);
  }

  #at(position: number): Place {
    return this.#places[position] as Place;
  }

  #endPiece(): void {
    while (this.#next < this.#places.length) this.#judge();
    this.#places = [];
    this.#next = 0;
    this.#end = 0;
    this.#counts = { known: 0, fast: 0, much: 0 };
  }

  #tally({ speed }: Place, sign: 1 | -1): void {
    if (speed === undefined) return;
    this.#counts.known += sign;
    if (speed > FAST) this.#counts.fast += sign;
    if (speed > MUCH_TOO_FAST) this.#counts.much += sign;
  }

  #judge(): void {
    const place = this.#at(this.#next);
    const before = this.#places[this.#next - 1];
    // Across a gap the window reaches to the fix on its other side.
    while (
      this.#end < this.#places.length &&
      (this.#end <= this.#next || this.#at(this.#end - 1).time - place.time < HALF)
    ) {
      this.#tally(this.#at(this.#end++), 1);
    }
    let old = 0;
    while (old < this.#next && place.time - this.#at(old + 1).time >= HALF) {
      this.#tally(this.#at(old++), -1);
    }
    this.#places.splice(0, old);
    this.#next -= old;
    this.#end -= old;

    const [from, to] = [this.#at(0), this.#at(this.#end - 1)];
    const elapsed = before ? place.time - before.time : 0;
    const straight = speedBetween(from, to);
    const { known, fast, much } = this.#counts;
    const enough = known >= this.#end * MEASURED_SHARE;
    this.#measured.add(place.index, elapsed, {
      fast: enough && straight > FAST && fast * 2 > known,
      much: enough && straight > MUCH_TOO_FAST && much * 2 > known,
    });
    const onward = goesOn(from, place, to);
    this.#unmeasured.add(place.index, elapsed, {
      fast: onward && straight > FAST,
      much: onward && straight > MUCH_TOO_FAST,
    });
    this.#next++;
  }
}

/** Metres per second in a straight line. */
const speedBetween = (from: Place, to: Place) =>
  to.time > from.time ? (distance(from, to) * 1000) / (to.time - from.time) : 0;

/** Whether the ways into and out of a fix are both fast, and the second does not lead back. */
function goesOn(from: Place, place: Place, to: Place): boolean {
  if (!(speedBetween(from, place) > FAST && speedBetween(place, to) > FAST)) return false;
  const [a, b] = [way(from, place), way(place, to)];
  const cosine = (a.east * b.east + a.north * b.north) / (length(a) * length(b));
  return cosine >= Math.cos((TURNING_BACK * Math.PI) / 180);
}

/** In degrees of latitude, close enough for a direction. */
function way(from: LatLon, to: LatLon) {
  let east = to.lon - from.lon;
  if (Math.abs(east) > 180) east -= Math.sign(east) * 360;
  const middle = ((from.lat + to.lat) / 2) * (Math.PI / 180);
  return { east: east * Math.cos(middle), north: to.lat - from.lat };
}
const length = ({ east, north }: { east: number; north: number }) => Math.hypot(east, north);

/**
 * The highest speed that the receiver measured, in metres per second: the median over 10 s.
 * Undefined where too few speeds were measured to tell.
 */
export function highestSpeed({
  stretches,
}: Track<SegmentedPoint & { readonly speed?: number }>): number | undefined {
  let highest: number | undefined;
  for (const stretch of stretches) {
    let end = 0;
    for (const [i, { time }] of stretch.entries()) {
      while (end < stretch.length && (stretch[end]?.time ?? 0) - time < HIGHEST_OVER * 1000) end++;
      if (end === stretch.length) break;
      const speeds = stretch
        .slice(i, end + 1)
        .flatMap(({ speed }) => (speed !== undefined && Number.isFinite(speed) ? [speed] : []));
      if (speeds.length < 2 || speeds.length * 2 < end + 1 - i) continue;
      const median = speeds.sort((a, b) => a - b)[Math.floor((speeds.length - 1) / 2)] as number;
      if (highest === undefined || median > highest) highest = median;
    }
  }
  return highest;
}
