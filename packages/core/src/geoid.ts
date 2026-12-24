import { isValidLatLon, type LatLon } from './latlon.ts';

/** Sea level by the EGM2008 model, mostly to about 0.1 m, at worst 3.7 m beside high mountains (ADR-1036). */
export interface Geoid {
  /** Metres of sea level above the WGS84 ellipsoid, negative where it is below; NaN for an invalid position. */
  height(at: LatLon): number;
  /** Metres above sea level; undefined without a valid altitude and position. */
  elevation(point: LatLon & { readonly altitude?: number }): number | undefined;
}

let geoid: Promise<Geoid> | undefined;

/** The model is loaded at the first call, so a web page fetches it only when it is needed. */
export function loadGeoid(): Promise<Geoid> {
  geoid ??= import('./geoid-grid.ts').then(
    ({ GRID }) => createGeoid(decodeGrid(GRID)),
    (error: unknown) => {
      geoid = undefined; // a later call tries again
      throw error;
    },
  );
  return geoid;
}

/** Nodes per degree. */
const DENSITY = 3;
const COLUMNS = 360 * DENSITY;
const ROWS = 180 * DENSITY + 1;
/** Metres per unit of the grid. */
const STEP = 0.1;

const ZERO = 83;
const MOST = 43;

/**
 * Rows from north to south, each from longitude 0 eastwards. The sum of a row's
 * differences up to a node is its height less that of the node north of it, or
 * its height in the first row. A character holds a difference of up to `MOST`
 * either way, which goes on in the next character when it is that large.
 */
function decodeGrid(text: string): Int16Array {
  const grid = new Int16Array(ROWS * COLUMNS);
  let at = 0;
  for (let row = 0; row < ROWS; row++) {
    let sum = 0;
    for (let i = row * COLUMNS; i < (row + 1) * COLUMNS; i++) {
      let part: number;
      do {
        part = text.charCodeAt(at++) - ZERO;
        sum += part;
      } while (part === MOST || part === -MOST);
      grid[i] = sum + (row > 0 ? (grid[i - COLUMNS] as number) : 0);
    }
  }
  return grid;
}

function createGeoid(grid: Int16Array): Geoid {
  function height(at: LatLon): number {
    if (!isValidLatLon(at)) return NaN;
    const y = (90 - at.lat) * DENSITY;
    const x = (at.lon < 0 ? at.lon + 360 : at.lon) * DENSITY;
    const row = Math.min(Math.floor(y), ROWS - 2);
    const column = Math.floor(x) % COLUMNS;
    const south = y - row;
    const east = x - Math.floor(x);
    const west = row * COLUMNS + column;
    // the last column is followed by the first, on longitude 360
    const next = row * COLUMNS + ((column + 1) % COLUMNS);
    const node = (index: number) => grid[index] as number;
    const north = node(west) + (node(next) - node(west)) * east;
    const below = node(west + COLUMNS) + (node(next + COLUMNS) - node(west + COLUMNS)) * east;
    return (north + (below - north) * south) * STEP;
  }

  return {
    height,
    elevation(point) {
      const elevation = (point.altitude ?? NaN) - height(point);
      return Number.isFinite(elevation) ? elevation : undefined;
    },
  };
}
