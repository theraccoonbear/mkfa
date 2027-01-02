import { distance } from '../distance.ts';
import { boundaryFrom, type Outline } from '../land/outline.ts';
import type { LatLon } from '../latlon.ts';
import { finish, type Steps } from '../steps.ts';
import type { PlaceKind } from './kinds.ts';
import { wordsOf } from './names.ts';

/** A place of the data that comes with the app. */
export interface KnownPlace extends LatLon {
  readonly name: string;
  readonly kinds: readonly PlaceKind[];
  /** Whose data it is, as it is to be credited. */
  readonly source?: string;
}

/** What is known of the places of an area, in which saved places are looked up (ADR-1208). */
export interface PlaceData {
  /** Changes with the content, so that results can be told that were made with another one. */
  readonly version: string;
  /** How many names there are, and in how many of them a word is. */
  readonly names: number;
  namesWith(word: string): number;
  /** Metres from a position to the covered area; 0 within it. */
  metresToArea(at: LatLon): number;
  /** Places within a distance whose names have at least one of the words. */
  near(at: LatLon, metres: number, words: ReadonlySet<string>): Iterable<KnownPlace>;
  /** Places anywhere whose names have all of the words. */
  named(words: ReadonlySet<string>): Iterable<KnownPlace>;
  /**
   * Does the slow part of `near`, or without a position that of `named`, ahead and in steps. The
   * next call of it with the same arguments is quick then.
   */
  prepare?(words: ReadonlySet<string>, near?: Circle): Iterable<void>;
}

export interface Circle {
  readonly at: LatLon;
  readonly metres: number;
}

const METRES_PER_DEGREE = 111_000;

/** Metres from a position to the nearest of the outlines; 0 within one. */
export function metresToOutlines(at: LatLon, outlines: readonly Outline[]): number {
  let least = Infinity;
  for (const outline of outlines) {
    const { inside, metres } = boundaryFrom(at, outline);
    if (inside) return 0;
    least = Math.min(least, metres);
  }
  return least;
}

/** In which row or column of squares of a side in degrees a latitude or longitude is. */
export const squareOf = (degrees: number, side: number): number => Math.floor(degrees / side);

/** The squares that a circle can touch, as `row,column`. Not for the poles or the 180th meridian. */
export function squaresNear({ lat, lon }: LatLon, metres: number, side: number): string[] {
  const high = metres / METRES_PER_DEGREE;
  const wide = high / Math.cos(((Math.abs(lat) + high) * Math.PI) / 180);
  const squares: string[] = [];
  for (let row = squareOf(lat - high, side); row <= squareOf(lat + high, side); row += 1)
    for (let column = squareOf(lon - wide, side); column <= squareOf(lon + wide, side); column += 1)
      squares.push(`${row},${column}`);
  return squares;
}

/** Places by each word of their names. */
export type ByWord = ReadonlyMap<string, readonly KnownPlace[]>;

export const byWord = (places: Iterable<KnownPlace>): ByWord => finish(byWordInSteps(places));

/** Names whose words are taken in one step. */
const STEP_NAMES = 100;

export function* byWordInSteps(places: Iterable<KnownPlace>): Steps<ByWord> {
  const found = new Map<string, KnownPlace[]>();
  let names = 0;
  for (const place of places) {
    for (const word of wordsOf(place.name)) {
      const sharing = found.get(word);
      if (sharing) sharing.push(place);
      else found.set(word, [place]);
    }
    names += 1;
    if (names % STEP_NAMES === 0) yield;
  }
  return found;
}

/** The places of some squares that `near` of `PlaceData` asks for. */
export function pickNear(
  squares: Iterable<ByWord>,
  at: LatLon,
  metres: number,
  words: ReadonlySet<string>,
): Set<KnownPlace> {
  const found = new Set<KnownPlace>();
  for (const square of squares)
    for (const word of words)
      for (const place of square.get(word) ?? [])
        if (distance(at, place) <= metres) found.add(place);
  return found;
}

/** The places of one square that have all of the words. */
export function pickNamed(square: ByWord, words: ReadonlySet<string>): KnownPlace[] {
  const [first, ...others] = [...words].map((word) => new Set(square.get(word)));
  return [...(first ?? [])].filter((place) => others.every((sharing) => sharing.has(place)));
}

const SIDE = 0.1;

/** Place data from a list in memory. */
export function placeDataOf(
  places: Iterable<KnownPlace>,
  area: readonly Outline[],
  version: string,
): PlaceData {
  const all = [...places];
  const words = byWord(all);
  const lists = new Map<string, KnownPlace[]>();
  for (const place of all) {
    const key = `${squareOf(place.lat, SIDE)},${squareOf(place.lon, SIDE)}`;
    const list = lists.get(key);
    if (list) list.push(place);
    else lists.set(key, [place]);
  }
  const squares = new Map([...lists].map(([key, list]) => [key, byWord(list)]));
  return {
    version,
    names: all.length,
    namesWith: (word) => words.get(word)?.length ?? 0,
    metresToArea: (at) => metresToOutlines(at, area),
    near(at, metres, wanted) {
      const around = squaresNear(at, metres, SIDE).flatMap((key) => squares.get(key) ?? []);
      return pickNear(around, at, metres, wanted);
    },
    named: (wanted) => pickNamed(words, wanted),
  };
}

/** Several sources as one, such as the two files of ADR-1208. */
export function joinPlaceData(parts: readonly PlaceData[]): PlaceData {
  const sum = (of: (part: PlaceData) => number) =>
    parts.reduce((total, part) => total + of(part), 0);
  return {
    version: parts.map(({ version }) => version).join('+'),
    names: sum(({ names }) => names),
    namesWith: (word) => sum((part) => part.namesWith(word)),
    metresToArea: (at) => Math.min(...parts.map((part) => part.metresToArea(at))),
    near: (at, metres, words) => parts.flatMap((part) => [...part.near(at, metres, words)]),
    named: (words) => parts.flatMap((part) => [...part.named(words)]),
    *prepare(words, near) {
      for (const part of parts) yield* part.prepare?.(words, near) ?? [];
    },
  };
}
