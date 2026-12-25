import type { Outline } from '@mkfa/core/land';
import type { ComponentType } from 'react';
import type { RecorderState } from '../../modules/recorder';
import type { Fix, Here } from './parcelFollower';

export interface ParcelHere {
  readonly on: boolean;
  readonly turn: (on: boolean) => void;
  readonly here: Here | undefined;
  readonly outlines: readonly Outline[] | undefined;
}

/** Only the browser build asks the parcel services itself (ADR-1058, ADR-1083). */
export const useParcelHere: (fix: Fix | undefined, now: number) => ParcelHere | undefined = () =>
  undefined;

export const ParcelLine: ComponentType<{
  parcel: ParcelHere | undefined;
  status: RecorderState['status'];
  accuracy: number;
}> = () => null;
