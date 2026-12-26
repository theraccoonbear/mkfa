import type { Geoid } from '@mkfa/core';
import type { BrowserFix } from './store';

/** Milliseconds from 1970 to 2001, where Apple's clock begins. */
const APPLE_EPOCH = Date.UTC(2001, 0, 1);
const DAY = 86_400_000;

/**
 * Unix time of a position. A browser that counts from 2001 is recognised by the
 * clock of the device; a time that fits neither gives way to that clock.
 */
export function timeOf(timestamp: number, now: number): number {
  const time = [timestamp, timestamp + APPLE_EPOCH].find((time) => Math.abs(time - now) < DAY);
  return Math.round(time ?? now);
}

/**
 * Whether this browser gives altitudes above sea level, against the
 * specification: those with Apple's engine, and Firefox on a Mac (ADR-1059).
 */
export const givesSeaLevel = ({ vendor, userAgent }: Pick<Navigator, 'vendor' | 'userAgent'>) =>
  vendor.startsWith('Apple') || /Macintosh.*Firefox\//.test(userAgent);

/**
 * A position as the recorder stores it. What the browser does not give is left
 * out. `geoid` turns an altitude above sea level into one above the ellipsoid;
 * null while it is needed and not loaded, so that no altitude is kept.
 */
export function toFix(
  {
    coords,
    timestamp,
  }: Pick<GeolocationPosition, 'timestamp'> & {
    readonly coords: Omit<GeolocationCoordinates, 'toJSON'>;
  },
  now: number,
  geoid: Pick<Geoid, 'height'> | null | undefined,
): BrowserFix {
  const { latitude: lat, longitude: lon } = coords;
  const amount = (value: number | null) =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
  const accuracy = amount(coords.accuracy);
  const speed = amount(coords.speed);
  // A negative accuracy is Core Location's way to say that there is no altitude.
  const altitude =
    typeof coords.altitude === 'number' &&
    Number.isFinite(coords.altitude) &&
    !(coords.altitudeAccuracy !== null && coords.altitudeAccuracy < 0) &&
    geoid !== null
      ? coords.altitude + (geoid?.height({ lat, lon }) ?? 0)
      : undefined;
  const altitudeAccuracy = altitude === undefined ? undefined : amount(coords.altitudeAccuracy);
  return {
    time: timeOf(timestamp, now),
    lat,
    lon,
    ...(accuracy !== undefined && { accuracy }),
    ...(altitude !== undefined && { altitude }),
    ...(altitudeAccuracy !== undefined && { altitudeAccuracy }),
    ...(speed !== undefined && { speed }),
  };
}
