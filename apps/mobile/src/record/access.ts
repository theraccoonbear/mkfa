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
