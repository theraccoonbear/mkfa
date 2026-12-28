import type { Fix } from '../modules/recorder';
import { T0, walk } from './walk';

/** Metres per second. */
export const RIDE = 20;
/** Metres: 15 minutes on foot at 1.4 m/s. */
export const HIKE = 900 * 1.4;

/** A fix a second: on foot from the start, then straight on at 20 m/s, as the receiver measures. */
export const hike = walk(0, 901, 1, 1, 1.4).map((fix) => ({ ...fix, speed: 1.4 }));
export const ride = (seconds: number, from = HIKE / RIDE) =>
  walk(from + 1, from + 1 + seconds, 1, 1, RIDE).map((fix, i) => ({
    ...fix,
    id: 902 + i,
    time: T0 + (901 + i) * 1000,
    speed: RIDE,
  }));
export const both: readonly Fix[] = [...hike, ...ride(360)];
