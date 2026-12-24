import type { Access } from '../../modules/recorder';

/** What keeps a recording from starting; `ask` means that the system has yet to be asked. */
export type Blocker = 'noReceiver' | 'ask' | 'denied' | 'approximate' | 'locationOff';

export function blockerOf(access: Access, asked: boolean): Blocker | undefined {
  if (!access.hasReceiver) return 'noReceiver';
  if (access.location !== 'precise') {
    if (!asked && access.canAskAgain) return 'ask';
    return access.location === 'approximate' ? 'approximate' : 'denied';
  }
  return access.locationOn ? undefined : 'locationOff';
}

export const explanations: Record<Blocker, string> = {
  noReceiver: 'This device has no satellite receiver, so it cannot record a route.',
  ask:
    'To draw and measure your route, mkfa needs your precise location. It is read only from Start ' +
    'to Stop, also while the screen is locked, and the route stays on this device. ' +
    'A notification shows that a recording is running.',
  denied: 'Without access to your location no route can be recorded.',
  approximate:
    'Only your approximate location is allowed. It can be kilometres off, which is no use for a ' +
    'route. Allow the precise location to record.',
  locationOff: 'Location is switched off on this device. Switch it on to record.',
};
