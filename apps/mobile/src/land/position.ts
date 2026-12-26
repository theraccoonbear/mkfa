import type { LatLon } from '@mkfa/core';
import { receiver } from '../../modules/recorder';

export interface Position extends LatLon {
  /** Radius in metres. */
  readonly accuracy: number;
}

export const ASKING = 'Waiting for the position. This is quicker outdoors.';

/**
 * Asks the receiver once, and first the user where Android has yet to. Resolves with a sentence
 * for the user when there is no position.
 */
export async function askPosition(): Promise<Position | string> {
  if (!receiver) return 'The app gets no position here. Tap the map instead.';
  try {
    let access = await receiver.access();
    if (!access.hasReceiver) {
      return 'This device has no satellite receiver. Tap the map instead.';
    }
    if (access.location !== 'precise' && access.canAskAgain) {
      access = await receiver.requestLocation();
    }
    if (access.location !== 'precise') {
      return access.location === 'none'
        ? 'The app is not allowed your location. Allow it in the settings of the phone for this app, or tap the map.'
        : 'Only your approximate location is allowed, which can be kilometres off. Allow the precise one in the settings of the phone for this app, or tap the map.';
    }
    if (!access.locationOn) {
      return 'Location is switched off on this device. Switch it on, or tap the map.';
    }
    return (
      (await receiver.position()) ??
      'No position was received. Try again, best with a clear view of the sky, or tap the map.'
    );
  } catch {
    // The error is dropped, as in the recorder: nothing about a position belongs in a log.
    return 'The position is not available. Tap the map instead.';
  }
}
