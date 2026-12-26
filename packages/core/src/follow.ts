import { distance } from './distance.ts';
import type { LatLon } from './latlon.ts';
import type { Point } from './point.ts';

/** So far from the route for so long, and one is off it (ADR-1119). */
export const OFF_ROUTE: OffRoute = { metres: 40, ms: 30_000 };
export interface OffRoute {
  readonly metres: number;
  readonly ms: number;
}

/** Metres between two nodes of a route. */
const SPACING = 10;
/** A longer route than 500 km has its nodes further apart. */
const MOST_NODES = 50_000;
/** Nodes that share a box, for finding those near a place. */
const BOX = 32;

/** Metres walked from one step of the calculation to the next. */
const STEP = 10;
// Costs are in metres: that much of the way walked does not fit.
/** Walking against a direction costs two metres for each, so it is given up after half of this. */
const TURN = 100;
/** At the start: for the direction against the route, and for a later pass at the same place. */
const UNLIKELY = 40;
/** On coming back to the route, for each metre between there and where it was left. */
const SKIPPED = 0.05;
/** After so many metres on the route its other passes are no longer considered. */
const SURE = 200;
/** Metres past the end of a loop from which on it is the next round. */
const NEXT_ROUND = 100;

type Direction = 1 | -1;

/** A place on a route near a position. */
interface Near {
  readonly node: number;
  /** From the position to the node. */
  readonly metres: number;
  /** From the start of the route to the place. */
  readonly along: number;
}

/** A route prepared for following: nodes at even distances, with what is needed to find them. */
export class FollowedRoute {
  /** Metres along its stretches. */
  readonly length: number;
  /** It ends where it begins. */
  readonly closed: boolean;
  readonly nodes: number;
  readonly #lat: Float64Array;
  readonly #lon: Float64Array;
  readonly #along: Float64Array;
  /** South, north, west and east of each box. */
  readonly #boxes: Float64Array;

  /** Nothing is counted between two stretches. */
  constructor(stretches: readonly (readonly LatLon[])[]) {
    let length = 0;
    for (const stretch of stretches) {
      for (let i = 1; i < stretch.length; i++) {
        length += distance(stretch[i - 1] as LatLon, stretch[i] as LatLon);
      }
    }
    this.length = length;
    const spacing = Math.max(SPACING, length / MOST_NODES);
    const lats: number[] = [];
    const lons: number[] = [];
    const alongs: number[] = [];
    const add = (lat: number, lon: number, along: number) => {
      lats.push(lat);
      // Continuous across the 180th meridian.
      lons.push(nearLon(lon, lons.at(-1) ?? lon));
      alongs.push(along);
    };
    let along = 0;
    for (const stretch of stretches) {
      let from = stretch[0];
      if (!from) continue;
      add(from.lat, from.lon, along);
      let due = along + spacing;
      for (let i = 1; i < stretch.length; i++) {
        const to = stretch[i] as LatLon;
        const metres = distance(from, to);
        const lon = nearLon(to.lon, from.lon) - from.lon;
        for (; due <= along + metres; due += spacing) {
          const part = (due - along) / metres;
          add(from.lat + (to.lat - from.lat) * part, from.lon + lon * part, due);
        }
        along += metres;
        from = to;
      }
      if (along > (alongs.at(-1) as number)) add(from.lat, from.lon, along);
    }
    this.nodes = lats.length;
    this.#lat = Float64Array.from(lats);
    this.#lon = Float64Array.from(lons);
    this.#along = Float64Array.from(alongs);
    this.#boxes = new Float64Array(Math.ceil(this.nodes / BOX) * 4);
    for (let box = 0; box * BOX < this.nodes; box++) {
      let [south, north, west, east] = [Infinity, -Infinity, Infinity, -Infinity];
      for (let i = box * BOX; i < Math.min((box + 1) * BOX, this.nodes); i++) {
        south = Math.min(south, lats[i] as number);
        north = Math.max(north, lats[i] as number);
        west = Math.min(west, lons[i] as number);
        east = Math.max(east, lons[i] as number);
      }
      this.#boxes.set([south, north, west, east], box * 4);
    }
    const [first, last] = [this.#place(0), this.#place(this.nodes - 1)];
    this.closed =
      first !== undefined &&
      last !== undefined &&
      length > 4 * OFF_ROUTE.metres &&
      distance(first, last) <= OFF_ROUTE.metres;
  }

  /** Metres from the start of the route to a node. */
  along(node: number): number {
    return this.#along[node] as number;
  }

  /** The places on the route within so many metres, one for each node there, in their order. */
  near(place: LatLon, metres: number): Near[] {
    const found: Near[] = [];
    this.#visit(
      place,
      () => metres,
      (node, away, x, y) => found.push({ node, metres: away, along: this.#beside(node, x, y) }),
    );
    return found;
  }

  /** Metres to the nearest node. */
  distanceTo(place: LatLon): number {
    let nearest = Infinity;
    this.#visit(
      place,
      () => nearest,
      (_, away) => (nearest = away),
    );
    return nearest;
  }

  /**
   * Metres along the route beside a place that is so far to the east and north of a node, at
   * most half way to the next node.
   */
  #beside(node: number, east: number, north: number): number {
    const along = this.along(node);
    // Between two stretches there is no way.
    const before = node > 0 && this.along(node - 1) < along ? node - 1 : node;
    const after = node + 1 < this.nodes && this.along(node + 1) > along ? node + 1 : node;
    if (before === after) return along;
    const [byLat, byLon] = degrees(this.#lat[node] as number);
    const x = ((this.#lon[after] as number) - (this.#lon[before] as number)) * byLon;
    const y = ((this.#lat[after] as number) - (this.#lat[before] as number)) * byLat;
    const ahead = (east * x + north * y) / (Math.hypot(x, y) || 1);
    return Math.min(
      (along + this.along(after)) / 2,
      Math.max((along + this.along(before)) / 2, along + ahead),
    );
  }

  #place(node: number): LatLon | undefined {
    const [lat, lon] = [this.#lat[node], this.#lon[node]];
    return lat === undefined || lon === undefined ? undefined : { lat, lon };
  }

  /** The nodes within the reach, which may shrink on the way. */
  #visit(
    place: LatLon,
    reach: () => number,
    found: (node: number, metres: number, east: number, north: number) => void,
  ) {
    const [byLat, byLon] = degrees(place.lat);
    const lon = nearLon(place.lon, this.#lon[0] ?? 0);
    const { lat } = place;
    const boxes = this.#boxes;
    for (let at = 0; at < boxes.length; at += 4) {
      const north = Math.max((boxes[at] as number) - lat, lat - (boxes[at + 1] as number), 0);
      const east = Math.max((boxes[at + 2] as number) - lon, lon - (boxes[at + 3] as number), 0);
      if (north * byLat > reach() || east * byLon > reach()) continue;
      const first = (at / 4) * BOX;
      for (let i = first; i < Math.min(first + BOX, this.nodes); i++) {
        const y = ((this.#lat[i] as number) - lat) * byLat;
        const x = ((this.#lon[i] as number) - lon) * byLon;
        const metres = Math.sqrt(x * x + y * y);
        if (metres <= reach()) found(i, metres, -x, -y);
      }
    }
  }
}

/** The same longitude, within half a turn of another one. */
const nearLon = (lon: number, other: number) => lon - 360 * Math.round((lon - other) / 360);

/** Metres in a degree of latitude and of longitude at a latitude. */
function degrees(lat: number): readonly [number, number] {
  const from = { lat, lon: 0 };
  return [
    distance({ lat: lat - 5e-4, lon: 0 }, { lat: lat + 5e-4, lon: 0 }) * 1000,
    distance(from, { lat, lon: 1e-3 }) * 1000,
  ];
}

export type Progress =
  | {
      readonly status: 'on';
      /** Metres along the route to its end in the direction walked. */
      readonly left: number;
      /** The route is walked against its direction, to its start. */
      readonly toStart: boolean;
    }
  /** `metres` from the route: not there yet, or off it. */
  | { readonly status: 'away'; readonly metres: number };

/** One way to explain what was walked so far: at this place of the route, in this direction. */
interface Guess {
  /** Metres from the start of the route; on a loop it goes on counting past the end. */
  readonly along: number;
  readonly direction: Direction;
  readonly cost: number;
  /** From the position to the node of that place. */
  readonly metres: number;
}

/**
 * How far somebody has got on a route (ADR-1119). Every place on the route near a position is a
 * guess, in both directions, and the one that fits the way walked best wins. A guess can only
 * go on along the route, so another part of it that is near is not taken for this one.
 */
export class RouteFollower {
  readonly #route: FollowedRoute;
  readonly #off: OffRoute;
  /** Empty before the route is reached and when it was left. */
  #guesses: readonly Guess[] = [];
  /** The best of them, which stays when the route is left. */
  #best: Guess | undefined;
  /** Metres walked since they were made. */
  #since = 0;
  #here: LatLon | undefined;
  /** The last position on the route. */
  #on: Point | undefined;
  /** Metres walked since the route was reached. */
  #walked = 0;
  /** Where a loop was joined; undefined on a route that has an end. */
  #joined: number | undefined;
  /** Where the distance left ends, counted like the guesses. */
  #goal = 0;

  constructor(route: FollowedRoute, off: OffRoute = OFF_ROUTE) {
    this.#route = route;
    this.#off = off;
  }

  clone(): RouteFollower {
    const copy = new RouteFollower(this.#route, this.#off);
    copy.#guesses = this.#guesses;
    copy.#best = this.#best;
    copy.#since = this.#since;
    copy.#here = this.#here;
    copy.#on = this.#on;
    copy.#walked = this.#walked;
    copy.#joined = this.#joined;
    copy.#goal = this.#goal;
    return copy;
  }

  /** The next position, of the judged route. */
  add(point: Point): void {
    const wasOn = this.#here !== undefined && this.#here === this.#on;
    if (this.#here) this.#since += distance(this.#here, point);
    this.#here = point;
    const walked = this.#since;
    if (wasOn && walked < STEP) {
      this.#on = point;
      return;
    }
    const near = this.#route.near(point, this.#off.metres);
    let guesses = this.#goOn(near, walked);
    if (guesses.length > 0) this.#walked += walked;
    else {
      const since = point.time - (this.#on?.time ?? -Infinity);
      if (this.#guesses.length > 0 && since <= this.#off.ms) return;
      guesses = this.#begin(near);
      this.#walked = 0;
    }
    this.#guesses = guesses;
    if (guesses.length === 0) return;
    const cheapest = guesses.reduce((a, b) => (b.cost < a.cost ? b : a));
    // Across a corner one walks less than the route, so the place right beside is seldom the cheapest.
    const best = guesses.reduce(
      (a, b) =>
        b.cost + b.metres < a.cost + a.metres &&
        b.direction === cheapest.direction &&
        Math.abs(b.along - cheapest.along) <= SPACING
          ? b
          : a,
      cheapest,
    );
    this.#guesses = guesses.filter(
      ({ along, cost }) =>
        cost - cheapest.cost <= 2 * TURN &&
        (this.#walked < SURE || Math.abs(along - best.along) <= SURE / 2),
    );
    const turned = best.direction !== this.#best?.direction;
    this.#best = best;
    if (turned || best.direction * (best.along - this.#goal) > NEXT_ROUND) this.#aim(best);
    this.#since = 0;
    this.#on = point;
  }

  /** Undefined before the first position. */
  progress(): Progress | undefined {
    if (!this.#here || this.#route.nodes === 0) return undefined;
    if (this.#guesses.length === 0 || !this.#best) {
      return { status: 'away', metres: this.#route.distanceTo(this.#here) };
    }
    const { along, direction } = this.#best;
    const left = direction * (this.#goal - along) - (this.#here === this.#on ? this.#since : 0);
    return {
      status: 'on',
      left: Math.min(this.#route.length, Math.max(0, left)),
      toStart: direction < 0 && this.#joined === undefined,
    };
  }

  /** The guesses that can be reached along the route from those before. */
  #goOn(near: readonly Near[], walked: number): Guess[] {
    const guesses: Guess[] = [];
    const reach = 3 * walked + this.#off.metres;
    const before = this.#guesses.map(({ along }) => along);
    const [first, last] = [Math.min(...before) - reach, Math.max(...before) + reach];
    let least = Infinity;
    for (const { along, metres } of near) {
      // Of a route that comes by many times, most places are out of reach. A loop comes by once.
      if (this.#joined === undefined && (along < first || along > last)) continue;
      let [forth, back, forthCost, backCost] = [0, 0, Infinity, Infinity];
      for (const guess of this.#guesses) {
        const step = this.#between(guess.along, along);
        if (Math.abs(step) > reach) continue;
        const asForth = guess.cost + Math.abs(step - walked) + (guess.direction > 0 ? 0 : TURN);
        const asBack = guess.cost + Math.abs(step + walked) + (guess.direction < 0 ? 0 : TURN);
        if (asForth < forthCost) [forth, forthCost] = [guess.along + step, asForth];
        if (asBack < backCost) [back, backCost] = [guess.along + step, asBack];
      }
      if (forthCost === Infinity) continue;
      const beside = walked * (metres / this.#off.metres) ** 2;
      guesses.push({ along: forth, direction: 1, cost: forthCost + beside, metres });
      guesses.push({ along: back, direction: -1, cost: backCost + beside, metres });
      least = Math.min(least, forthCost + beside, backCost + beside);
    }
    return guesses.map((guess) => ({ ...guess, cost: guess.cost - least }));
  }

  /** Metres along the route from one place to another, on a loop the shorter way round. */
  #between(from: number, to: number): number {
    const { length } = this.#route;
    const step = to - from;
    return this.#joined === undefined ? step : step - length * Math.round(step / length);
  }

  /** All that is near, at the start or on coming back. */
  #begin(near: readonly Near[]): Guess[] {
    if (near.length === 0) return [];
    const before = this.#best;
    const passes = this.#passes(near);
    const nearest = near.reduce((a, b) => (b.metres < a.metres ? b : a));
    if (!before && this.#route.closed && passes.every((pass) => pass === 0)) {
      this.#joined = nearest.along;
    }
    const from = before?.along ?? nearest.along;
    return near.flatMap(({ along: place, metres }, i) => {
      const along = from + this.#between(from, place);
      const beside = STEP * (metres / this.#off.metres) ** 2;
      const elsewhere = before ? SKIPPED * Math.abs(along - from) : passes[i] === 0 ? 0 : UNLIKELY;
      return ([1, -1] as const).map((direction) => ({
        ...{ along, direction, metres },
        cost: beside + elsewhere + (direction === (before?.direction ?? 1) ? 0 : UNLIKELY),
      }));
    });
  }

  /** Which time the route comes by at each of the places, from 0. The ends of a loop are one. */
  #passes(near: readonly Near[]): number[] {
    const apart = 4 * this.#off.metres;
    let pass = 0;
    const passes = near.map(({ along }, i) => {
      if (along - (near[i - 1]?.along ?? along) > apart) pass++;
      return pass;
    });
    const start = near[0]?.along ?? 0;
    const end = this.#route.length - (near.at(-1)?.along ?? 0);
    const oneRound = this.#route.closed && pass === 1 && start + end <= apart;
    return oneRound ? passes.map(() => 0) : passes;
  }

  /** Sets the goal: an end of the route or, on a loop, where it was joined. */
  #aim({ along, direction }: Guess): void {
    const { length } = this.#route;
    if (this.#joined === undefined) {
      this.#goal = direction > 0 ? length : 0;
      return;
    }
    const rounds = (along + direction * NEXT_ROUND - this.#joined) / length;
    this.#goal = this.#joined + length * (direction > 0 ? Math.ceil(rounds) : Math.floor(rounds));
  }
}
