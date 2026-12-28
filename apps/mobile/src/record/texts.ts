import type { Blocker } from './access';

export const explanations: Record<Blocker, string> = {
  noReceiver: 'This device has no satellite receiver, so it cannot record a route.',
  ask:
    'To draw and measure your route, mkfa needs your precise location. For the route it is read ' +
    'only from Start to Stop, also while the screen is locked, and the route stays on this device. ' +
    'A notification shows that a recording is running.',
  denied: 'Without access to your location no route can be recorded.',
  approximate:
    'Only your approximate location is allowed. It can be kilometres off, which is no use for a ' +
    'route. Allow the precise location to record.',
  locationOff: 'Location is switched off on this device. Switch it on to record.',
};

/** What has to be known before Start. */
export const beforeStart: readonly string[] = [];

export const notSaved =
  'The route cannot be saved at the moment. Is the storage full? Until it can, new positions wait ' +
  'in memory and are lost if the app ends.';

export const failure = 'The recorder does not answer.';

export const cutOffBy = 'the app was closed or the device restarted';
