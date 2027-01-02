import type { LatLon } from '../latlon.ts';
import type { KnownFact } from './cross.ts';
import { kindsByName } from './kinds.ts';
import type { MatchResult } from './match.ts';

/** A place of the data, as it was stored with a lookup. */
export interface FoundPlace extends LatLon {
  readonly name: string;
  readonly kinds: readonly string[];
  /** Whose data it is. */
  readonly source: string;
}

/** What the user says about a place (ADR-1213). What is absent was not corrected. */
export interface Corrections {
  readonly kinds?: readonly string[];
  readonly position?: LatLon;
  /** The place of the data that it is, or null when it is none of those found. */
  readonly match?: FoundPlace | null;
}

export interface Found<F extends KnownFact> {
  readonly title: string | null;
  readonly facts: readonly F[];
  readonly lookup: string | null;
  readonly candidates: readonly FoundPlace[];
}

/** The source of what was corrected. Never stored as a fact. */
export const CORRECTION = 'correction';

export const isSamePlace = (a: FoundPlace, b: FoundPlace): boolean =>
  a.name === b.name && a.source === b.source && a.lat === b.lat && a.lon === b.lon;

/** What is known of a place once the corrections are laid over what was found. */
export function applyCorrections<F extends KnownFact>(
  { title, facts: known, lookup, candidates }: Found<F>,
  { kinds, position, match }: Corrections,
): Omit<Found<F | (KnownFact & { readonly address: null })>, 'title'> {
  const made = (source: string, of: readonly string[] | null, at?: LatLon) => ({
    ...{ source, address: null, kinds: of },
    ...{ lat: at?.lat ?? null, lon: at?.lon ?? null },
  });
  let facts: (F | ReturnType<typeof made>)[] = [...known];
  if (match !== undefined) {
    // A match has the kinds that the name says among its own, and they are true without it too.
    const byName = kindsByName(title ?? '');
    facts = facts.filter(({ source }) => source !== 'data' && source !== 'name');
    if (byName.length > 0) facts.push(made('name', byName));
    if (match) facts.push(made('data', match.kinds, match));
  }
  if (kinds) {
    facts = [...facts.map((fact) => ({ ...fact, kinds: null })), made(CORRECTION, kinds)];
  }
  if (position) {
    facts = facts.map((fact) => ({ ...fact, lat: null, lon: null }));
    facts.push(made(CORRECTION, null, position));
  }
  if (match === undefined) return { facts, lookup, candidates };
  if (match === null)
    return {
      facts,
      lookup:
        lookup === ('outside' satisfies MatchResult) ? lookup : ('none' satisfies MatchResult),
      candidates: [],
    };
  const others = candidates.filter((one) => !isSamePlace(one, match));
  return { facts, lookup: 'matched' satisfies MatchResult, candidates: [match, ...others] };
}
