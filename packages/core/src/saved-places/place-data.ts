import { distance } from '../distance.ts';
import { boundaryFrom, type Outline } from '../land/outline.ts';
import type { LatLon } from '../latlon.ts';
import type { PlaceKind } from './kinds.ts';
import { wordsOf } from './names.ts';

/** A place of the data that comes with the app. */
export interface KnownPlace extends LatLon {
  readonly name: string;
  readonly kinds: readonly PlaceKind[];
}

/** What is known of the places of an area, in which saved places are looked up (ADR-1208). */
export interface PlaceData {
  /** Changes with the content, so that results can be told that were made with another one. */
  readonly version: string;
  /** Metres from a position to the covered area; 0 within it. */
  metresToArea(at: LatLon): number;
  /** Places whose names have one of the words, near a position or anywhere. */
  withWords(
    words: ReadonlySet<string>,
    near?: { readonly at: LatLon; readonly metres: number },
  ): Iterable<KnownPlace>;
  /** In how many names a word is, and how many names there are. */
  readonly names: number;
  namesWith(word: string): number;
}

/** Side of the squares that places are looked up by, in degrees. */
const SQUARE = 0.1;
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

/** The squares that a circle can touch, as `row,column`. Not meant for the poles or the 180th meridian. */
export function squaresNear({ lat, lon }: LatLon, metres: number): string[] {
  const high = metres / METRES_PER_DEGREE;
  const wide = high / Math.cos(((Math.abs(lat) + high) * Math.PI) / 180);
  const squares: string[] = [];
  for (let row = squareOf(lat - high); row <= squareOf(lat + high); row += 1)
    for (let column = squareOf(lon - wide); column <= squareOf(lon + wide); column += 1)
      squares.push(`${row},${column}`);
  return squares;
}
const squareOf = (degrees: number) => Math.floor(degrees / SQUARE);

/** Place data from a list in memory. */
export function placeDataOf(
  places: Iterable<KnownPlace>,
  area: readonly Outline[],
  version: string,
): PlaceData {
  const squares = new Map<string, Map<string, KnownPlace[]>>();
  const counts = new Map<string, number>();
  let names = 0;
  for (const place of places) {
    names += 1;
    const key = `${squareOf(place.lat)},${squareOf(place.lon)}`;
    const square = squares.get(key) ?? new Map<string, KnownPlace[]>();
    squares.set(key, square);
    for (const word of wordsOf(place.name)) {
      counts.set(word, (counts.get(word) ?? 0) + 1);
      const sharing = square.get(word);
      if (sharing) sharing.push(place);
      else square.set(word, [place]);
    }
  }
  return {
    version,
    names,
    namesWith: (word) => counts.get(word) ?? 0,
    metresToArea: (at) => metresToOutlines(at, area),
    withWords(words, near) {
      const found = new Set<KnownPlace>();
      for (const key of near ? squaresNear(near.at, near.metres) : squares.keys()) {
        const square = squares.get(key);
        if (!square) continue;
        for (const word of words)
          for (const place of square.get(word) ?? [])
            if (!near || distance(near.at, place) <= near.metres) found.add(place);
      }
      return found;
    },
  };
}
