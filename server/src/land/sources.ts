import { padUs, type LandSource } from '@mkfa/core/land';
import { minnesotaParcels } from './minnesota-parcels.ts';
import { wisconsinParcels } from './wisconsin-parcels.ts';

/** Every source there is an adapter for, by id. Which ones are used is configuration. */
export const LAND_SOURCES: Readonly<Record<string, (fetcher: typeof fetch) => LandSource>> = {
  'pad-us': padUs,
  'wi-parcels': wisconsinParcels,
  'mn-metro-parcels': minnesotaParcels,
};

/** Only sources whose terms clearly allow this use (ADR-1008, ADR-1019). */
export const DEFAULT_LAND_SOURCES = 'pad-us';

/** Names the program to the sources, which a web page cannot do. */
export const landFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, headers: { 'user-agent': 'land-lookup' } });
