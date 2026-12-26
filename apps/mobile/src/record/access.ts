import type { Access } from '../../modules/recorder';

/** What keeps a recording from starting; `ask` means that the system has yet to be asked. */
export type Blocker = 'noReceiver' | 'ask' | 'denied' | 'approximate' | 'locationOff';

/**
 * `explained`: what a recording needs has been said before. The location may be allowed already, for
 * "Where am I", but not the notification.
 */
export function blockerOf(access: Access, asked: boolean, explained = true): Blocker | undefined {
  if (!access.hasReceiver) return 'noReceiver';
  if (access.location !== 'precise') {
    if (!asked && access.canAskAgain) return 'ask';
    return access.location === 'approximate' ? 'approximate' : 'denied';
  }
  if (!explained && !asked && !access.notifications) return 'ask';
  return access.locationOn ? undefined : 'locationOff';
}
