import { distance } from '../distance.ts';
import type { LatLon } from '../latlon.ts';

/** Longitude and latitude in WGS 84, in the order of GeoJSON. */
export type Position = readonly [lon: number, lat: number];
type Ring = readonly Position[];

/** The coordinates of a GeoJSON MultiPolygon: parts, each with its outer ring and then its holes. */
export type Outline = readonly (readonly Ring[])[];

/**
 * An outline from the rings of an ArcGIS polygon, which come in one list: outer rings clockwise,
 * holes counterclockwise, the first point of each repeated at its end
 * (https://developers.arcgis.com/rest/services-reference/enterprise/geometry-objects/).
 * Undefined when there is none or when it is malformed.
 */
export function toOutline(rings: unknown): Outline | undefined {
  if (!Array.isArray(rings) || rings.length === 0 || !rings.every(isRing)) return undefined;
  const parts: Ring[][] = [];
  const holes: Ring[] = [];
  for (const ring of rings) {
    if (isClockwise(ring)) parts.push([ring]);
    else holes.push(ring);
  }
  for (const hole of holes) {
    const part = parts.find(([outer]) => outer && isInside(middleOfFirstSide(hole), outer));
    if (part) part.push(hole);
    else parts.push([hole]);
  }
  return parts;
}

const isRing = (ring: unknown): ring is Ring =>
  Array.isArray(ring) && ring.length > 3 && ring.every(isPosition);

const isPosition = (point: unknown): point is Position => {
  if (!Array.isArray(point)) return false;
  const [lon, lat] = point as unknown[];
  return (
    typeof lon === 'number' &&
    typeof lat === 'number' &&
    Math.abs(lon) <= 180 &&
    Math.abs(lat) <= 90
  );
};

/** The sides of a ring. */
function* sides(ring: Ring): Generator<readonly [Position, Position]> {
  let from: Position | undefined;
  for (const to of ring) {
    if (from) yield [from, to];
    from = to;
  }
}

function isClockwise(ring: Ring): boolean {
  let sum = 0;
  for (const [[x1, y1], [x2, y2]] of sides(ring)) sum += (x2 - x1) * (y2 + y1);
  return sum > 0;
}

/** Not a corner, because a hole may touch the outer ring in one. */
function middleOfFirstSide([a = [0, 0], b = a]: Ring): Position {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

/** By the even-odd rule. */
function isInside([x, y]: Position, ring: Ring): boolean {
  let inside = false;
  for (const [[x1, y1], [x2, y2]] of sides(ring)) {
    if (y1 > y !== y2 > y && x < x1 + ((y - y1) / (y2 - y1)) * (x2 - x1)) inside = !inside;
  }
  return inside;
}

export interface Boundary {
  readonly inside: boolean;
  /** Metres to the nearest point of the boundary, holes included. */
  readonly metres: number;
}

/** Where a point is in relation to an outline. Not meant for outlines across the antimeridian. */
export function boundaryFrom({ lat, lon }: LatLon, outline: Outline): Boundary {
  const point: Position = [lon, lat];
  // Near enough to find the nearest point, whose distance is then measured properly.
  const width = Math.cos((lat * Math.PI) / 180);
  let inside = false;
  let least = Infinity;
  let nearest = point;
  for (const ring of outline.flat()) {
    if (isInside(point, ring)) inside = !inside;
    for (const [[x1, y1], [x2, y2]] of sides(ring)) {
      const [ax, ay] = [(x1 - lon) * width, y1 - lat];
      const [dx, dy] = [(x2 - x1) * width, y2 - y1];
      const along = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      const away = Math.hypot(ax + along * dx, ay + along * dy);
      if (away >= least) continue;
      least = away;
      nearest = [x1 + along * (x2 - x1), y1 + along * (y2 - y1)];
    }
  }
  return { inside, metres: distance({ lat, lon }, { lon: nearest[0], lat: nearest[1] }) };
}
