export interface LatLon {
  /** Degrees north, WGS84. */
  readonly lat: number;
  /** Degrees east, WGS84. */
  readonly lon: number;
}

export function isValidLatLon({ lat, lon }: LatLon): boolean {
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}
