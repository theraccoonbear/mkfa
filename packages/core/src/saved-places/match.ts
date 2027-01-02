import { distance } from '../distance.ts';
import type { LatLon } from '../latlon.ts';
import type { Steps } from '../steps.ts';
import type { PositionHint } from './address.ts';
import { kindsByName, type PlaceKind } from './kinds.ts';
import { similarity, wordsOf } from './names.ts';
import type { Circle, KnownPlace, PlaceData } from './place-data.ts';

/** Goes up with every change that can give another result for the same place and data. */
export const MATCHING_VERSION = 1;

/** What is known of a saved place before it is looked up. */
export interface PlaceToMatch {
  readonly name: string;
  /** Where it is, when a list or a shared text says so. Goes before the hint. */
  readonly position?: LatLon | undefined;
  /** Roughly where it is, from the id in its address (ADR-1207). */
  readonly hint?: PositionHint | undefined;
}

export interface Candidate {
  readonly place: KnownPlace;
  /** From 0 to 1, by the share of right answers for such a likeness of names (ADR-1209). */
  readonly confidence: number;
}

/**
 * `matched`: sure enough to be used without asking.
 * `suggested`: something like it was found, to be confirmed or refused by the user.
 * `none`: looked up within the covered area and not found.
 * `outside`: seems to lie outside the covered area, so nothing can be said.
 * `position unknown`: there is no position to look at. Places of that name anywhere in the area are
 * given as candidates, but it can be a place elsewhere in the world.
 */
export type MatchResult = 'matched' | 'suggested' | 'none' | 'outside' | 'position unknown';

export interface PlaceMatch {
  readonly result: MatchResult;
  /** Empty when the kind is not known. */
  readonly kinds: readonly PlaceKind[];
  /** `data`: from the place that was matched. `name`: only from the words of the name. */
  readonly kindsFrom?: 'data' | 'name';
  /** The position given, or that of the matched place. None when several places share the name. */
  readonly position?: LatLon;
  /** The best first. With `matched`, the first is the place. */
  readonly candidates: readonly Candidate[];
  /** What the result was made with. With another version of either, a place is looked up again. */
  readonly madeWith: { readonly matching: number; readonly data: string };
}

/** 99% of the usable hints are not further off (docs/research/place-data.md). */
const HINT_RADIUS = 12_000;
/** Parks and trails are marked at different points of the same place by different sources. */
const POSITION_RADIUS = 1000;
/** Names less alike are not worth a suggestion. */
const LEAST_LIKENESS = 0.5;
/** Names of this likeness differ in a word that says little. */
const CLOSE = 0.7;
/** All words are the same; less than 1 for the sake of rounding. */
const SAME_WORDS = 0.999;
/** Candidates this much less alike than the best are not considered with it. */
const MARGIN = 0.05;
/** Candidates within this distance of the best are records of one place. */
const SAME_PLACE = 1000;
/** Share of the candidates that must have a kind when they are not one place. */
const MOST = 0.75;
/** From here on a match is used without asking. */
export const SURE = 0.9;
const MOST_CANDIDATES = 5;
/** Words in fewer names than this all weigh the same. */
const RARE = 5;

/** Where to look for a place: nowhere known, or around its position or its hint. */
function circleOf({ position, hint }: PlaceToMatch): Circle | undefined {
  if (position) return { at: position, metres: POSITION_RADIUS };
  return hint && { at: { lat: hint.nearLat, lon: hint.nearLon }, metres: HINT_RADIUS };
}

/** Does the slow part of `matchPlace` ahead, in steps. */
export function* prepareMatch(saved: PlaceToMatch, data: PlaceData): Steps<void> {
  const near = circleOf(saved);
  if (near && data.metresToArea(near.at) > near.metres) return;
  yield* data.prepare?.(wordsOf(saved.name), near) ?? [];
}

/** Looks a saved place up by its name, near its position or its hint. */
export function matchPlace(saved: PlaceToMatch, data: PlaceData): PlaceMatch {
  const madeWith = { matching: MATCHING_VERSION, data: data.version };
  const byName = kindsByName(saved.name);
  const unmatched = (result: MatchResult, found: readonly Alike[] = []): PlaceMatch => ({
    result,
    kinds: byName,
    ...(byName.length > 0 && { kindsFrom: 'name' as const }),
    ...(saved.position && { position: saved.position }),
    candidates: found.slice(0, MOST_CANDIDATES).map(candidateOf),
    madeWith,
  });

  const near = circleOf(saved);
  if (!near) {
    const same = alike(saved, byName, data).filter(({ likeness }) => likeness > SAME_WORDS);
    return unmatched('position unknown', same);
  }
  const away = data.metresToArea(near.at);
  if (away > near.metres) return unmatched('outside');
  const found = alike(saved, byName, data, near);
  const best = found[0];
  if (!best) return unmatched(away > 0 ? 'outside' : 'none');

  const top = found.filter(({ likeness }) => likeness >= best.likeness - MARGIN);
  const together = top.every(({ place }) => distance(place, best.place) <= SAME_PLACE);
  const kinds = [...new Set(top.flatMap(({ place }) => place.kinds))].filter(
    (kind) =>
      together || top.filter(({ place }) => place.kinds.includes(kind)).length >= MOST * top.length,
  );
  if (best.confidence < SURE || kinds.length === 0) return unmatched('suggested', found);
  const position = saved.position ?? (together ? onlyPosition(best.place) : undefined);
  return {
    result: 'matched',
    // "State Park" says "hike" whatever the category says (ADR-1208)
    kinds: [...new Set([...kinds, ...byName])],
    kindsFrom: 'data',
    ...(position && { position }),
    candidates: found.slice(0, MOST_CANDIDATES).map(candidateOf),
    madeWith,
  };
}

interface Alike extends Candidate {
  readonly likeness: number;
}
const candidateOf = ({ place, confidence }: Alike): Candidate => ({ place, confidence });

/** Places with a name like it, the most alike first, and among those the nearest. */
function alike(
  saved: PlaceToMatch,
  byName: readonly PlaceKind[],
  data: PlaceData,
  near?: Circle,
): Alike[] {
  const words = wordsOf(saved.name);
  const weightOf = (word: string) =>
    Math.log(1 + data.names / Math.max(RARE, data.namesWith(word)));
  const found: Alike[] = [];
  const places = near ? data.near(near.at, near.metres, words) : data.named(words);
  for (const place of places) {
    // "… Trailhead" is not the park of that name, though most of the words are the same
    if (byName.length > 0 && !byName.some((kind) => place.kinds.includes(kind))) continue;
    const likeness = similarity(words, wordsOf(place.name), weightOf);
    if (likeness < LEAST_LIKENESS) continue;
    found.push({
      place,
      likeness,
      confidence: confidenceOf(likeness, saved.position !== undefined),
    });
  }
  const metres = new Map(near && found.map(({ place }) => [place, distance(near.at, place)]));
  return found.sort(
    (a, b) => b.likeness - a.likeness || (metres.get(a.place) ?? 0) - (metres.get(b.place) ?? 0),
  );
}

/** The share of right answers among 564 found with a hint and 518 with a position (ADR-1209). */
function confidenceOf(likeness: number, exact: boolean): number {
  if (likeness > SAME_WORDS) return exact ? 0.97 : 0.95;
  if (likeness >= CLOSE) return exact ? 0.95 : 0.79;
  return exact ? 0.88 : 0.71;
}

const onlyPosition = ({ lat, lon }: LatLon): LatLon => ({ lat, lon });
