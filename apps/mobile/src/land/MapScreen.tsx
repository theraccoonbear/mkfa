import type { ComponentType } from 'react';

/** Only the browser build has this screen: the apps open on the recorder (ADR-1058). */
export const MapScreen: ComponentType<{
  openRecord?: (() => void) | undefined;
  openRecordings: () => void;
}> = () => null;
