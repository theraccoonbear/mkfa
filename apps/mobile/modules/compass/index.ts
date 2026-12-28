import type { CompassReading, MagneticField } from '@mkfa/core';
import { requireOptionalNativeModule } from 'expo';

export interface Compass {
  /** The sensors run while there is a listener. A phone without a compass never calls it. */
  addListener(event: 'reading', listener: (reading: CompassReading) => void): { remove(): void };
  field(lat: number, lon: number, time: number): MagneticField;
}

/** Only Android has it. */
export const compass = requireOptionalNativeModule<Compass>('MkfaCompass') ?? undefined;
