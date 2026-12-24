import { padUs } from './pad-us.ts';
import type { LandSource } from './source.ts';
import { wisconsinParcels } from './wisconsin-parcels.ts';

/** Every source there is an adapter for, by id. Which ones are used is configuration. */
export const LAND_SOURCES: Readonly<Record<string, (fetcher: typeof fetch) => LandSource>> = {
  'pad-us': padUs,
  'wi-parcels': wisconsinParcels,
};

/** Only sources whose terms clearly allow this use (ADR-1008). */
export const DEFAULT_LAND_SOURCES = 'pad-us';
