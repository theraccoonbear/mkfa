import type { LatLon } from '../latlon.ts';

// The centre of an S2 cell, as the S2 library defines it:
// https://s2geometry.io/devguide/s2cell_hierarchy

const MAX_LEVEL = 30;

/** For each orientation of the curve, the quadrant (i, j) at each position along it. */
const QUADRANTS = [
  ['00', '01', '11', '10'],
  ['00', '10', '11', '01'],
  ['11', '10', '00', '01'],
  ['11', '01', '00', '10'],
] as const;
/** How the orientation changes within the quadrant at each position. */
const TURNS = [1, 0, 0, 3] as const;

/** From the position on a side of the cube to the tangent, by S2's quadratic projection. */
function project(s: number): number {
  return s >= 0.5 ? (4 * s * s - 1) / 3 : (1 - 4 * (1 - s) * (1 - s)) / 3;
}

/**
 * The centre of the cell with this id, up to 16 hexadecimal digits without "0x";
 * undefined for a number that is not the id of a cell.
 */
export function s2CellCentre(id: string): LatLon | undefined {
  if (!/^[0-9a-f]{1,16}$/i.test(id)) return undefined;
  const bits = Array.from(id.padStart(16, '0'), (digit) =>
    parseInt(digit, 16).toString(2).padStart(4, '0'),
  ).join('');
  // Three bits for the face, two for each level, then a one and only zeros.
  const face = parseInt(bits.slice(0, 3), 2);
  const level = (bits.lastIndexOf('1') - 3) / 2;
  if (face > 5 || level < 0 || !Number.isInteger(level) || level > MAX_LEVEL) return undefined;

  let orientation = face & 1;
  let i = 0;
  let j = 0;
  for (let at = 3; at < 3 + 2 * level; at += 2) {
    const position = parseInt(bits.slice(at, at + 2), 2);
    const quadrant = QUADRANTS[orientation]?.[position] ?? '00';
    i = 2 * i + Number(quadrant[0]);
    j = 2 * j + Number(quadrant[1]);
    orientation ^= TURNS[position] ?? 0;
  }
  const u = project((i + 0.5) / 2 ** level);
  const v = project((j + 0.5) / 2 ** level);
  const [x, y, z] = (
    [
      [1, u, v],
      [-u, 1, v],
      [-u, -v, 1],
      [-1, -v, -u],
      [v, -1, -u],
      [v, u, -1],
    ] as const
  )[face as 0 | 1 | 2 | 3 | 4 | 5];
  const degrees = 180 / Math.PI;
  return { lat: Math.atan2(z, Math.hypot(x, y)) * degrees, lon: Math.atan2(y, x) * degrees };
}
