import { useSyncExternalStore } from 'react';
import { readSetting, writeSetting } from './setting';

/** Kilometres and metres, or miles and feet. */
export type Units = 'km' | 'mi';

let units: Units | undefined;
const listeners = new Set<() => void>();

const get = (): Units => (units ??= readSetting('units') === 'mi' ? 'mi' : 'km');

export function setUnits(next: Units): void {
  units = next;
  writeSetting('units', next);
  for (const listener of listeners) listener();
}

/** The units chosen on this device, for every place that shows a distance (ADR-1041). */
export const useUnits = (): Units =>
  useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, get);
