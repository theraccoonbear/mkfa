import type { Outline } from '@mkfa/core/land';
import type { Land } from './useLandLookup';

/** The outlines in the answers, once each: the units of a condominium share theirs. */
export function outlinesOf(land: Land): readonly Outline[] {
  if (land.status !== 'asked') return [];
  const outlines = new Map<string, Outline>();
  for (const answer of land.answers) {
    for (const { outline } of answer.status === 'match' ? answer.records : []) {
      if (outline) outlines.set(JSON.stringify(outline), outline);
    }
  }
  return [...outlines.values()];
}

export interface Pixel {
  readonly x: number;
  readonly y: number;
}

/** Smaller than this on its longer side, a parcel is hidden by the mark of the place. */
const SMALL = 40;
/** The part of the way from the middle of the map to its edge within which a boundary is seen. */
const INNER = 0.8;

/**
 * How the map has to change for the parcel around `place` to be recognised: not at all, closer to
 * see it, or this many zoom levels further out, with the place in the middle, to see the nearest
 * boundary. Everything is in pixels of the map as it is, `rings` as they are drawn on it.
 */
export function changeFor(
  rings: readonly (readonly Pixel[])[],
  place: Pixel,
  { width, height }: { readonly width: number; readonly height: number },
): 'none' | 'closer' | { readonly zoomOut: number } {
  const xs = rings.flatMap((ring) => ring.map(({ x }) => x));
  const ys = rings.flatMap((ring) => ring.map(({ y }) => y));
  const extent = (values: number[]) =>
    values.reduce((a, b) => Math.max(a, b), -Infinity) -
    values.reduce((a, b) => Math.min(a, b), Infinity);
  if (Math.max(extent(xs), extent(ys)) < SMALL) return 'closer';
  const middle = { x: width / 2, y: height / 2 };
  if (reach(rings, middle, middle) <= INNER) return 'none';
  return { zoomOut: Math.max(0, Math.log2(reach(rings, place, middle) / INNER)) };
}

/** How far the boundary is from a point, where 1 is as far as from the middle of the map to its edge. */
function reach(rings: readonly (readonly Pixel[])[], from: Pixel, half: Pixel): number {
  let least = Infinity;
  for (const ring of rings) {
    let a: Pixel | undefined;
    for (const corner of ring) {
      const b = { x: (corner.x - from.x) / half.x, y: (corner.y - from.y) / half.y };
      if (a) {
        const [dx, dy] = [b.x - a.x, b.y - a.y];
        const along = Math.min(1, Math.max(0, -(a.x * dx + a.y * dy) / (dx * dx + dy * dy || 1)));
        least = Math.min(least, Math.max(Math.abs(a.x + along * dx), Math.abs(a.y + along * dy)));
      }
      a = b;
    }
  }
  return least;
}
