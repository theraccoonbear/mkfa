import { distance } from '../distance.ts';
import type { LatLon } from '../latlon.ts';
import type { PlaceKind } from './kinds.ts';
import type { MatchResult } from './match.ts';

/** Whether one of the chosen is enough, or all of them have to fit. */
export type Mode = 'any' | 'all';

/** Nothing chosen means no condition. Between lists and kinds it is always "and". */
export interface Choice {
  readonly lists: ReadonlySet<number>;
  readonly listMode: Mode;
  readonly kinds: ReadonlySet<PlaceKind>;
  readonly kindMode: Mode;
}

/** What a source knows, as in the store (ADR-1210). */
export interface KnownFact {
  /** `user`, `data` (the match), `name` (the words of the name), or where a place was saved from. */
  readonly source: string;
  readonly lat: number | null;
  readonly lon: number | null;
  readonly kinds: readonly string[] | null;
}

export interface CrossablePlace {
  readonly lists: readonly number[];
  readonly facts: readonly KnownFact[];
  /** A `MatchResult`, or null before the place was looked up. */
  readonly lookup: string | null;
  readonly candidates: readonly { readonly kinds: readonly string[] }[];
}

/** Places of the chosen lists. Only those whose known kind is another one are in none of these. */
export interface Crossed<T> {
  readonly found: readonly T[];
  /** The kind is not certain, but fits if a suggestion is right. */
  readonly suggested: readonly T[];
  readonly unknown: readonly T[];
  /** The kind is not known, because the data does not cover where the place seems to be. */
  readonly outside: readonly T[];
}

const ofUser = (facts: readonly KnownFact[]) => facts.filter(({ source }) => source === 'user');

/** What the user says about the kind goes before everything else. */
export function knownKinds(facts: readonly KnownFact[]): readonly string[] {
  const all = (some: readonly KnownFact[]) => [
    ...new Set(some.flatMap(({ kinds }) => kinds ?? [])),
  ];
  const own = all(ofUser(facts));
  return own.length > 0 ? own : all(facts);
}

/** The exact position: that of the user, then of where the place was saved from, then of the match. */
export function knownPosition(facts: readonly KnownFact[]): LatLon | undefined {
  const rest = facts.filter(({ source }) => source !== 'user' && source !== 'data');
  const match = facts.filter(({ source }) => source === 'data');
  for (const { lat, lon } of [...ofUser(facts), ...rest, ...match])
    if (lat !== null && lon !== null) return { lat, lon };
  return undefined;
}

function fits<T>(chosen: ReadonlySet<T>, mode: Mode, has: ReadonlySet<unknown>): boolean {
  if (chosen.size === 0) return true;
  const isThere = (one: T) => has.has(one);
  return mode === 'all' ? [...chosen].every(isThere) : [...chosen].some(isThere);
}

/** Crosses lists with kinds (#211). The order of the places stays. */
export function crossPlaces<T extends CrossablePlace>(
  places: readonly T[],
  { lists, listMode, kinds, kindMode }: Choice,
): Crossed<T> {
  const crossed = {
    found: [] as T[],
    suggested: [] as T[],
    unknown: [] as T[],
    outside: [] as T[],
  };
  for (const place of places) {
    if (!fits(lists, listMode, new Set(place.lists))) continue;
    const known = knownKinds(place.facts);
    // The words of a name say one kind, and not that there is no other.
    const isSettled = place.facts.some((fact) => fact.source !== 'name' && fact.kinds?.length);
    if (fits(kinds, kindMode, new Set(known))) crossed.found.push(place);
    else if (isSettled) continue;
    else if (
      place.candidates.some((one) => fits(kinds, kindMode, new Set([...known, ...one.kinds])))
    )
      crossed.suggested.push(place);
    else if (known.length > 0) continue;
    else if (place.lookup === ('outside' satisfies MatchResult)) crossed.outside.push(place);
    else crossed.unknown.push(place);
  }
  return crossed;
}

export interface Located<T> {
  readonly place: T;
  /** Undefined without an exact position: the hint can be kilometres off, and is not used. */
  readonly metres?: number;
}

/** The nearest first. Places without an exact position come last, in the order they had. */
export function byDistance<T extends Pick<CrossablePlace, 'facts'>>(
  places: readonly T[],
  from: LatLon,
): Located<T>[] {
  return places
    .map((place): Located<T> => {
      const at = knownPosition(place.facts);
      return at ? { place, metres: distance(from, at) } : { place };
    })
    .sort((a, b) => compare(a.metres ?? Infinity, b.metres ?? Infinity));
}

const compare = (a: number, b: number) => (a === b ? 0 : a - b);

/** An area of a map, in degrees. */
export type Box = readonly [west: number, south: number, east: number, north: number];

/** The places whose exact position is in the area, and those without one, which may be there too. */
export function withinBox<T extends Pick<CrossablePlace, 'facts'>>(
  places: readonly T[],
  [west, south, east, north]: Box,
): { readonly inside: readonly T[]; readonly unplaced: readonly T[] } {
  const inside: T[] = [];
  const unplaced: T[] = [];
  // A map that was moved across the antimeridian can count on beyond 180 degrees, or start anew.
  const width = east < west ? east - west + 360 : east - west;
  for (const place of places) {
    const at = knownPosition(place.facts);
    if (!at) unplaced.push(place);
    else if (at.lat >= south && at.lat <= north && turn(at.lon - west) <= width) inside.push(place);
  }
  return { inside, unplaced };
}

/** An angle as degrees from 0 up to 360. */
const turn = (degrees: number) => ((degrees % 360) + 360) % 360;
