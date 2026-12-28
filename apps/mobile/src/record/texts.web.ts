import type { Blocker } from './access';

/** texts.ts for the browser, where recording ends with the page and the screen (ADR-1059). */
export const explanations: Record<Blocker, string> = {
  noReceiver: 'This browser gives no positions, so it cannot record a route.',
  ask:
    'To draw and measure your route, mkfa needs your precise location. It is read only from Start ' +
    'to Stop, and the route stays in this browser. The browser asks you next.',
  denied:
    'The browser refuses this page your location, so no route can be recorded. Allow it in the ' +
    'settings of the browser for this page and, on a phone, in those of the phone for the browser.',
  approximate: 'Only your approximate location is allowed, which is no use for a route.',
  locationOff: 'Location is switched off on this device. Switch it on to record.',
};

export const beforeStart: readonly string[] = [
  'This records only while the page is open and the screen is on. To record with a locked phone, ' +
    'use the Android app.',
  'Recordings stay in this browser and are sent nowhere. Clearing the browser’s data deletes them, ' +
    'as does closing a private window, and Safari may delete them after 7 days without a visit. Other pages on ' +
    'theraccoonbear.github.io could read them.',
];

export const notSaved =
  'The route cannot be saved: nothing is being recorded. Is the storage full?';

export const failure =
  'This browser cannot store or read recordings. Is its storage full, or does it refuse this page ' +
  'to store data?';

export const cutOffBy = 'the page was closed or loaded again';
