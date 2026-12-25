import type { LatLon } from '@mkfa/core';

export interface Position extends LatLon {
  /** Radius in metres. */
  readonly accuracy: number;
}

const TIMEOUT_MS = 20_000;

const FAILURES: Record<number, string> = {
  1: 'The position is not available: location is not allowed for this page, or is switched off on this device. Allow it in the settings of the browser and the device, or tap the map.',
  2: 'This device cannot tell its position at the moment. Try again later, or tap the map.',
  3: 'The position took too long. Try again, best with a clear view of the sky, or tap the map.',
};

/** Asks the browser, which asks the user. Resolves with a sentence for the user when there is none. */
export function askPosition(): Promise<Position | string> {
  if (!window.isSecureContext || !navigator.geolocation) {
    return Promise.resolve('This browser gives this page no position. Tap the map instead.');
  }
  return new Promise((resolve) =>
    navigator.geolocation.getCurrentPosition(
      ({ coords: { latitude: lat, longitude: lon, accuracy } }) => resolve({ lat, lon, accuracy }),
      ({ code }) =>
        resolve(FAILURES[code] ?? 'The position is not available. Tap the map instead.'),
      { enableHighAccuracy: true, timeout: TIMEOUT_MS, maximumAge: 10_000 },
    ),
  );
}
