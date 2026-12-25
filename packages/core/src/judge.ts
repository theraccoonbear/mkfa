import { Chain, type Decision, JUMP, type Link } from './chain.ts';
import { distance } from './distance.ts';
import { isValidLatLon, type LatLon } from './latlon.ts';
import type { RecordedFix } from './recording.ts';
import type { SegmentedPoint } from './track.ts';

// Which fixes of a route on foot are plausible, and where the others probably
// were (ADR-1074). The fixes themselves are never changed.

/** Metres per second that nobody recording a route on foot exceeds: 12 mph. */
export const FASTEST = 5.4;
/** Seconds over which a speed is judged: within one, the error of a position counts for more. */
const SPAN = 10;
/** Metres that a step over SPAN may be off by without being fast. */
const POSITION_ERROR = 10;
/** A single step of so many seconds is no short burst: its speed must be near the pace. */
const SUSTAINED = 30;
/** For so many seconds before and after a wrong fix the others do not tell the pace. */
const DOUBT = 60;
/** Metres per second to assume until there is a pace: between a walk and a run. */
const UNKNOWN_PACE = 2.2;
/** Least number of fixes on each side that tell it, however far apart they are. */
const PACE_FIXES = 5;
/** Milliseconds of known speeds that are enough for a pace. */
const PACE_KNOWN = 20_000;
/** Seconds of the window that tells the pace of the moment. */
export const PACE_WINDOW = 120;
/** Price of each metre beyond what the pace of the moment allows. */
const HASTE = 0.5;
/** Price of what a single step goes beyond it: 1 for each metre, and this for each square metre. */
const LEAP = 0.3;
/**
 * Metres that a single step may be off by, and how many more for each second it takes, up to
 * half of POSITION_ERROR: the error of a receiver that works changes slowly.
 */
const STEP_ERROR = 1;
const STEP_ERROR_GROWTH = 0.3;
/** Within this many metres of one place for REST_SECONDS is a rest. */
const REST_RADIUS = 12;
const REST_SECONDS = 90;
const REST_FIXES = 6;
/** Metres per second into and out of a rest, and the seconds before its end that it can take. */
const WAY_SPEED = 1.4;
const WAY_SECONDS = 15;
/** Fixes that a window holds at most, whatever their rate. */
const MAX_WINDOW = 400;
/** A wrong fix is given a place on the line between good ones this close in time or space. */
const FILL_SECONDS = 60;
const FILL_METRES = 100;
/** Metres that altitudes may be off by, and the climb per metre on the ground and per second. */
const ALTITUDE_ERROR = 12;
const SLOPE = 0.6;
const CLIMB = 0.2;

export type SegmentedFix = RecordedFix & SegmentedPoint;

/**
 * Why a fix is not kept. `invalid`: no position or time. `time`: its time does
 * not fit between those around it. `speed`: it could not be reached on foot.
 * `pace`: it could, but not at the pace of the moment. `rest`: the receiver
 * drifted while standing still.
 */
export type Reason = 'invalid' | 'time' | 'speed' | 'pace' | 'rest';

export interface Judgement {
  readonly verdict: 'kept' | 'moved' | 'leftOut';
  readonly reason?: Reason;
  /** Estimated; only when moved. */
  readonly position?: LatLon;
  /** Nothing explains how it was reached: it is not to be connected with what comes before. */
  readonly jump?: true;
  /**
   * Present when the altitude of the fix is not to be used: an estimate, or null
   * without one.
   */
  readonly altitude?: number | null;
}

/** A judgement on the way through the stages. */
interface Draft {
  readonly fix: SegmentedFix;
  verdict: Judgement['verdict'];
  reason?: Reason;
  position: LatLon;
  jump: boolean;
  trusted: boolean;
  altitude?: number | null;
  /** Metres per second over the last SPAN. */
  speed?: number;
  /** Metres per second of the trusted fixes around. */
  readonly pace: number;
  /** Seconds since the fix before. */
  readonly interval: number;
}

/** Takes drafts in order and returns those it has finished with, in the same order. */
interface Stage {
  add(draft: Draft): Draft[];
  /** The rest; the stage is of no use afterwards. */
  end(): Draft[];
  clone(): Stage;
}

const seconds = (from: Draft, to: Draft) => (to.fix.time - from.fix.time) / 1000;
const metres = (from: Draft, to: Draft) => distance(from.position, to.position);

/** More for a fix that stands for more time, less for one that calls itself inaccurate. */
function weight({ fix, interval }: Draft): number {
  const claimed = fix.accuracy !== undefined && fix.accuracy > 50 ? 50 / fix.accuracy : 1;
  return (1 + Math.min(Math.max(interval, 0), 15) / 15) * Math.max(claimed, 0.1);
}

/** The believed fix SPAN before, or the last one when that is longer ago. */
function spanStart(from: Link<Draft>, to: Draft): Draft {
  let link = from;
  while (seconds(link.item, to) < SPAN && link.before) link = link.before;
  return link.item;
}

/** The point at a share of the way from one place to another. */
function onLine(from: LatLon, to: LatLon, share: number): LatLon {
  let east = to.lon - from.lon;
  if (Math.abs(east) > 180) east -= Math.sign(east) * 360;
  let lon = from.lon + east * share;
  if (Math.abs(lon) > 180) lon -= Math.sign(lon) * 360;
  return { lat: from.lat + (to.lat - from.lat) * share, lon };
}

/** Finds those that a person on foot could have reached at all. Only they tell the pace. */
class Trust implements Stage {
  #chain = new Chain<Draft>({ weight, step: possible });

  add(draft: Draft): Draft[] {
    return this.#chain.add(draft, draft.verdict === 'kept').map(trusted);
  }

  end(): Draft[] {
    return this.#chain.pending().map(trusted);
  }

  clone(): Trust {
    const copy = new Trust();
    copy.#chain = this.#chain.clone();
    return copy;
  }
}

const trusted = ({ item, believed, jump }: Decision<Draft>): Draft => ({
  ...item,
  trusted: believed,
  jump,
});

/**
 * Leaves out what does not fit the pace, and puts it between its neighbours if
 * they are near. It decides anew about those that were not trusted.
 */
class Reach implements Stage {
  #chain = new Chain<Draft>({ weight, step: usual });
  /** The last believed one, and the disbelieved since. */
  #last: Draft | undefined;
  #open: Draft[] = [];

  add(draft: Draft): Draft[] {
    return this.#take(this.#chain.add(draft, draft.verdict === 'kept'));
  }

  end(): Draft[] {
    return [...this.#take(this.#chain.pending()), ...this.#open];
  }

  clone(): Reach {
    const copy = new Reach();
    copy.#chain = this.#chain.clone();
    copy.#last = this.#last;
    copy.#open = this.#open.slice();
    return copy;
  }

  #take(decisions: readonly Decision<Draft>[]): Draft[] {
    const done: Draft[] = [];
    for (const { item, believed, jump } of decisions) {
      if (!believed) {
        const reason = item.reason ?? (item.trusted ? 'pace' : 'speed');
        this.#open.push({ ...item, verdict: 'leftOut', reason, jump: false });
        // Without this a receiver that never recovers would hold everything back.
        if (this.#open.length > MAX_WINDOW) {
          done.push(...this.#open.splice(0));
          this.#last = undefined;
        }
        continue;
      }
      const draft = { ...item, jump };
      const last = this.#last;
      const near =
        last !== undefined &&
        !jump &&
        (seconds(last, draft) <= FILL_SECONDS || metres(last, draft) <= FILL_METRES) &&
        // Faster than usual, so one of the two is probably wrong itself.
        metres(last, draft) <= steady(last, draft) * seconds(last, draft) + POSITION_ERROR / 2;
      for (const wrong of this.#open) done.push(near ? fill(last, draft, wrong) : wrong);
      done.push(draft);
      this.#open = [];
      this.#last = draft;
    }
    return done;
  }
}

function fill(from: Draft, to: Draft, wrong: Draft): Draft {
  if (wrong.reason === 'invalid') return wrong;
  if (!(seconds(from, wrong) > 0 && seconds(wrong, to) > 0)) {
    return { ...wrong, verdict: 'leftOut', reason: 'time' };
  }
  return {
    ...wrong,
    verdict: 'moved',
    position: onLine(from.position, to.position, seconds(from, wrong) / seconds(from, to)),
  };
}

/** Whether anybody could get there on foot. */
function possible(from: Link<Draft>, to: Draft): number {
  const elapsed = seconds(from.item, to);
  if (elapsed <= 0) return JUMP;
  const start = spanStart(from, to);
  const over = Math.max(
    metres(from.item, to) - elapsed * FASTEST,
    metres(start, to) - seconds(start, to) * FASTEST,
  );
  return over <= POSITION_ERROR ? 0 : 5 + 2 * (over - POSITION_ERROR);
}

const steady = (from: Draft, to: Draft) =>
  Math.max(fastest(from, SUSTAINED), fastest(to, SUSTAINED));

/** Metres per second that fit the pace around the fix, over a step of so many seconds. */
function fastest({ pace }: Draft, elapsed: number): number {
  const burst = Math.max(pace * 2, 2);
  const steady = Math.max(pace * 1.4, 1.5);
  const share = Math.min(Math.max((elapsed - SPAN) / (SUSTAINED - SPAN), 0), 1);
  return Math.min(burst + (steady - burst) * share + 0.5, FASTEST);
}

/** The same, and what goes beyond the pace of the moment has its price for each metre. */
function usual(from: Link<Draft>, to: Draft): number {
  const elapsed = seconds(from.item, to);
  if (elapsed <= 0) return JUMP;
  const start = spanStart(from, to);
  const span = seconds(start, to);
  const speed = Math.max(0, metres(start, to) - POSITION_ERROR / 2) / span;
  const limit = Math.max(fastest(start, 0), fastest(to, 0));
  const allowed = Math.max(fastest(from.item, elapsed), fastest(to, elapsed)) * elapsed;
  const error = Math.min(STEP_ERROR + elapsed * STEP_ERROR_GROWTH, POSITION_ERROR / 2);
  const leap = Math.max(0, metres(from.item, to) - allowed - error);
  return (
    possible(from, to) + Math.max(0, speed - limit) * elapsed * HASTE + leap + leap ** 2 * LEAP
  );
}

/** Sets the limit from the pace of the believed fixes around, by a median over time. */
class Pace implements Stage {
  readonly #window: number;
  /** Fixes whose speed counts at the moment, the first `#next` of them judged. */
  #around: Draft[] = [];
  #next = 0;
  #doubtUntil = -Infinity;
  #wrong = false;
  #lastTrusted = -Infinity;
  /** The last that was known, for when there is too little to go by. */
  #pace = UNKNOWN_PACE;
  /** The first ones, until a pace is known. */
  #early: Draft[] | undefined = [];
  #known = false;
  /** Milliseconds spent at each speed, in steps of 0.1 m/s. */
  #spent: number[] = new Array<number>(60).fill(0);

  constructor(window: number) {
    this.#window = window * 500;
  }

  add(draft: Draft): Draft[] {
    const measured = { ...draft };
    if (draft.trusted) {
      // The time of a wrong fix may be wrong as well, so only this one's is used.
      if (this.#wrong) this.#doubtUntil = draft.fix.time + DOUBT * 1000;
      this.#wrong = false;
      this.#lastTrusted = draft.fix.time;
      const speed =
        draft.jump || draft.fix.time <= this.#doubtUntil ? undefined : this.#speed(draft);
      if (speed !== undefined) measured.speed = speed;
    } else if (!this.#wrong && draft.verdict === 'kept') {
      this.#wrong = true;
      this.#doubtSince(this.#lastTrusted - DOUBT * 1000);
    }
    const done: Draft[] = [];
    while (this.#next < this.#around.length) {
      const waiting = this.#around[this.#next] as Draft;
      const apart = draft.fix.time - waiting.fix.time;
      const after = this.#around.length - this.#next;
      const early = !draft.trusted || apart <= this.#window || after < PACE_FIXES;
      if (early && after < MAX_WINDOW) break;
      done.push(this.#judge());
    }
    this.#around.push(measured);
    this.#count(measured, 1);
    return this.#sinceKnown(done);
  }

  end(): Draft[] {
    const done: Draft[] = [];
    while (this.#next < this.#around.length) done.push(this.#judge());
    return [...this.#sinceKnown(done), ...(this.#early ?? [])];
  }

  /** The start is judged by the first pace that is known after it, so it waits for that. */
  #sinceKnown(done: Draft[]): Draft[] {
    if (!this.#early) return done;
    this.#early.push(...done);
    if (!this.#known && this.#early.length <= MAX_WINDOW) return [];
    const { pace } = this.#early.at(-1) as Draft;
    const all = this.#early.map((draft) =>
      this.#known && draft.pace === UNKNOWN_PACE ? { ...draft, pace } : draft,
    );
    this.#early = undefined;
    return all;
  }

  clone(): Pace {
    const copy = new Pace(this.#window / 500);
    copy.#around = this.#around.slice();
    copy.#next = this.#next;
    copy.#doubtUntil = this.#doubtUntil;
    copy.#wrong = this.#wrong;
    copy.#lastTrusted = this.#lastTrusted;
    copy.#pace = this.#pace;
    copy.#known = this.#known;
    copy.#early = this.#early?.slice();
    copy.#spent = this.#spent.slice();
    return copy;
  }

  #doubtSince(time: number): void {
    for (const [i, draft] of this.#around.entries()) {
      const { speed, ...rest } = draft;
      if (speed === undefined || rest.fix.time < time) continue;
      this.#count(draft, -1);
      this.#around[i] = rest;
    }
  }

  #speed(draft: Draft): number | undefined {
    let start: Draft | undefined;
    for (let i = this.#around.length - 1; i >= 0; i--) {
      const earlier = this.#around[i] as Draft;
      // Across a wrong one the speed is what the limit allowed, not what was walked.
      if (!earlier.trusted) return undefined;
      start = earlier;
      if (earlier.jump || seconds(earlier, draft) >= SPAN) break;
    }
    if (!start || !(seconds(start, draft) > 0)) return undefined;
    return metres(start, draft) / seconds(start, draft);
  }

  #judge(): Draft {
    const draft = this.#around[this.#next++] as Draft;
    let old = 0;
    while (
      old < this.#next - 1 &&
      ((draft.trusted &&
        draft.fix.time - (this.#around[old] as Draft).fix.time > this.#window &&
        this.#next - old > PACE_FIXES) ||
        this.#next - old > MAX_WINDOW)
    ) {
      this.#count(this.#around[old++] as Draft, -1);
    }
    this.#around.splice(0, old);
    this.#next -= old;
    const total = this.#spent.reduce((sum, time) => sum + time, 0);
    let pace = 0;
    for (let sum = 0; pace < this.#spent.length; pace++) {
      sum += this.#spent[pace] as number;
      if (sum * 2 >= total) break;
    }
    const known = total >= PACE_KNOWN && this.#around.length >= PACE_FIXES;
    if (known) {
      this.#pace = pace / 10;
      this.#known = true;
    }
    return { ...draft, pace: this.#pace };
  }

  #count({ speed, interval }: Draft, sign: 1 | -1): void {
    if (speed === undefined) return;
    const bin = Math.min(this.#spent.length - 1, Math.round(speed * 10));
    const time = Math.min(Math.max(Math.round(interval * 1000), 0), 60_000);
    this.#spent[bin] = (this.#spent[bin] as number) + sign * time;
  }
}

/** Holds the position still during a rest. */
class Rest implements Stage {
  #place: LatLon | undefined;
  /** The last one before those that are open. */
  #before: Draft | undefined;
  #open: Draft[] = [];

  add(draft: Draft): Draft[] {
    const done = this.#take(draft);
    for (const one of done) if (one.verdict !== 'leftOut') this.#before = one;
    return done;
  }

  end(): Draft[] {
    this.#place = undefined;
    return this.#open.splice(0);
  }

  clone(): Rest {
    const copy = new Rest();
    copy.#place = this.#place;
    copy.#before = this.#before;
    copy.#open = this.#open.slice();
    return copy;
  }

  #take(draft: Draft): Draft[] {
    if (draft.verdict === 'leftOut') {
      if (this.#open.length === 0) return [draft];
      this.#open.push(draft);
      return this.#open.length > MAX_WINDOW ? this.#open.splice(0) : [];
    }
    const done = draft.jump ? this.end() : [];
    if (this.#place) {
      const place = this.#place;
      const off = distance(place, draft.position);
      if (off <= REST_RADIUS) {
        this.#open.push(resting(draft, place));
        // The newest are still open: they may be on the way out.
        const settled = this.#open.findIndex((open) => seconds(open, draft) <= WAY_SECONDS);
        return [...done, ...this.#open.splice(0, settled)];
      }
      this.#place = undefined;
      done.push(...this.#open.splice(0).map((open) => walked(open, draft, place)));
    }
    this.#open.push(draft);
    let place = middle(this.#open);
    while (
      this.#open.length > MAX_WINDOW ||
      this.#open.some(
        ({ verdict, position }) => verdict !== 'leftOut' && distance(place, position) > REST_RADIUS,
      )
    ) {
      done.push(this.#open.shift() as Draft);
      while (this.#open[0]?.verdict === 'leftOut') done.push(this.#open.shift() as Draft);
      place = middle(this.#open);
    }
    const used = this.#open.filter(({ verdict }) => verdict !== 'leftOut');
    const first = used[0] as Draft;
    if (used.length >= REST_FIXES && seconds(first, draft) >= REST_SECONDS) {
      this.#place = place;
      const before = first.jump
        ? undefined
        : (done.findLast(({ verdict }) => verdict !== 'leftOut') ?? this.#before);
      this.#open = this.#open.map((open) => {
        const held = resting(open, place);
        return before ? walked(held, before, place) : held;
      });
      const settled = this.#open.findIndex((open) => seconds(open, draft) <= WAY_SECONDS);
      done.push(...this.#open.splice(0, settled));
    }
    return done;
  }
}

/**
 * A fix of a rest, on the way between its place and the fix before or after it
 * when it is so close in time that one would have to leap otherwise.
 */
function walked(draft: Draft, other: Draft, place: LatLon): Draft {
  if (draft.verdict === 'leftOut') return draft;
  const way = distance(place, other.position);
  const share = Math.abs(seconds(other, draft)) / (way / WAY_SPEED);
  if (!(share < 1)) return draft;
  return { ...draft, position: onLine(other.position, place, share) };
}

function resting(draft: Draft, position: LatLon): Draft {
  if (draft.verdict === 'leftOut') return draft;
  return { ...draft, verdict: 'moved', reason: draft.reason ?? 'rest', position };
}

/** The mean of the positions in use, all close to each other. */
function middle(drafts: readonly Draft[]): LatLon {
  let count = 0;
  let north = 0;
  let east = 0;
  let first: LatLon | undefined;
  for (const { verdict, position } of drafts) {
    if (verdict === 'leftOut') continue;
    first ??= position;
    let lon = position.lon - first.lon;
    if (Math.abs(lon) > 180) lon -= Math.sign(lon) * 360;
    count++;
    north += position.lat - first.lat;
    east += lon;
  }
  if (!first) return { lat: NaN, lon: NaN };
  let lon = first.lon + east / count;
  if (Math.abs(lon) > 180) lon -= Math.sign(lon) * 360;
  return { lat: first.lat + north / count, lon };
}

const height = (draft: Draft) => draft.fix.altitude as number;

/** The same choice for altitudes, apart from that for positions. */
class Heights implements Stage {
  #chain = new Chain<Draft>({
    weight,
    step(from, to) {
      const elapsed = seconds(from.item, to);
      if (elapsed <= 0) return JUMP;
      const rise = Math.abs(height(to) - height(from.item));
      const over = rise - metres(from.item, to) * SLOPE - elapsed * CLIMB - ALTITUDE_ERROR;
      return over <= 0 ? 0 : 5 + 2 * over;
    },
  });
  #last: Draft | undefined;
  #open: Draft[] = [];

  add(draft: Draft): Draft[] {
    // The altitude of a fix that is somewhere else belongs to that other place.
    const own = draft.verdict === 'kept' || draft.reason === 'rest';
    return this.#take(this.#chain.add(draft, own && Number.isFinite(draft.fix.altitude)));
  }

  end(): Draft[] {
    return [...this.#take(this.#chain.pending()), ...this.#open.map((open) => without(open))];
  }

  clone(): Heights {
    const copy = new Heights();
    copy.#chain = this.#chain.clone();
    copy.#last = this.#last;
    copy.#open = this.#open.slice();
    return copy;
  }

  #take(decisions: readonly Decision<Draft>[]): Draft[] {
    const done: Draft[] = [];
    for (const { item, believed } of decisions) {
      if (!believed) {
        this.#open.push(item);
        if (this.#open.length > MAX_WINDOW) {
          done.push(...this.#open.splice(0).map((open) => without(open)));
          this.#last = undefined;
        }
        continue;
      }
      for (const open of this.#open) done.push(without(open, this.#last, item));
      done.push(item);
      this.#open = [];
      this.#last = item;
    }
    return done;
  }
}

function without(draft: Draft, before?: Draft, after?: Draft): Draft {
  if (draft.fix.altitude === undefined) return draft;
  if (draft.verdict === 'leftOut' || !before || !after) return { ...draft, altitude: null };
  const share = seconds(before, draft) / seconds(before, after);
  if (!(share >= 0 && share <= 1)) return { ...draft, altitude: null };
  return { ...draft, altitude: height(before) + (height(after) - height(before)) * share };
}

function judgement({ verdict, reason, position, jump, altitude }: Draft): Judgement {
  return {
    verdict,
    ...(reason && { reason }),
    ...(verdict === 'moved' && { position }),
    ...(jump && { jump }),
    ...(altitude !== undefined && { altitude }),
  };
}

const stages = (window: number): Stage[] => [
  new Trust(),
  new Pace(window),
  new Reach(),
  new Rest(),
  new Heights(),
];

function endAll(all: readonly Stage[]): Judgement[] {
  let drafts: Draft[] = [];
  for (const stage of all)
    drafts = [...drafts.flatMap((draft) => stage.add(draft)), ...stage.end()];
  return drafts.map(judgement);
}

/**
 * Judges the fixes of a recording as they come. All that `add` has returned,
 * followed by `provisional()`, is one judgement for each fix, in their order,
 * and the same as `judgeFixes` gives for the fixes so far.
 */
export class Judge {
  readonly #window: number;
  #stages: Stage[];
  #last: SegmentedFix | undefined;

  constructor(paceWindow = PACE_WINDOW) {
    this.#window = paceWindow;
    this.#stages = stages(paceWindow);
  }

  /** The judgements that become final with these fixes; they never change again. */
  add(fixes: Iterable<SegmentedFix>): Judgement[] {
    const done: Judgement[] = [];
    for (const fix of fixes) {
      const last = this.#last;
      // Between two segments anything may have happened, so each is judged alone.
      if (last && last.segment !== fix.segment) {
        done.push(...endAll(this.#stages));
        this.#stages = stages(this.#window);
      }
      const valid = isValidLatLon(fix) && Number.isFinite(fix.time);
      const sameSegment = last !== undefined && last.segment === fix.segment;
      let drafts: Draft[] = [
        {
          fix,
          verdict: valid ? 'kept' : 'leftOut',
          ...(!valid && { reason: 'invalid' }),
          position: { lat: fix.lat, lon: fix.lon },
          jump: false,
          trusted: valid,
          pace: UNKNOWN_PACE,
          interval: valid && sameSegment ? (fix.time - last.time) / 1000 : 0,
        },
      ];
      if (valid || !sameSegment) this.#last = fix;
      for (const stage of this.#stages) drafts = drafts.flatMap((draft) => stage.add(draft));
      for (const draft of drafts) done.push(judgement(draft));
    }
    return done;
  }

  /** The judgements that are still open, as they stand now. */
  provisional(): Judgement[] {
    return endAll(this.#stages.map((stage) => stage.clone()));
  }
}

/** One judgement for each fix of a recording, given in the order they were recorded. */
export function judgeFixes(fixes: Iterable<SegmentedFix>, paceWindow = PACE_WINDOW): Judgement[] {
  const judge = new Judge(paceWindow);
  const final = judge.add(fixes);
  return final.concat(judge.provisional());
}

/**
 * The fixes as judged: without those left out, and with the estimates in place
 * of what is wrong. A new segment begins at each jump, so that nothing connects
 * across it; segments are numbered from 1.
 */
export function applyJudgements(
  fixes: readonly SegmentedFix[],
  judgements: readonly Judgement[],
): SegmentedPoint[] {
  const points: SegmentedPoint[] = [];
  let segment = 0;
  let last: number | undefined;
  for (const [i, fix] of fixes.entries()) {
    const { verdict, position, jump, altitude: judged } = judgements[i] as Judgement;
    if (verdict === 'leftOut') continue;
    if (fix.segment !== last || jump) segment++;
    last = fix.segment;
    const altitude = judged === undefined ? fix.altitude : judged;
    const { lat, lon } = position ?? fix;
    points.push({
      time: fix.time,
      lat,
      lon,
      ...(verdict === 'kept' && fix.accuracy !== undefined && { accuracy: fix.accuracy }),
      ...(altitude !== undefined && altitude !== null && { altitude }),
      segment,
    });
  }
  return points;
}
