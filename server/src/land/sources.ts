import {
  minnesotaParcels,
  minnesotaStatewideParcels,
  padUs,
  wisconsinParcels,
  type LandSource,
} from '@mkfa/core/land';

/** Every source there is an adapter for, by id. Which ones are used is configuration. */
export const LAND_SOURCES: Readonly<Record<string, (fetcher: typeof fetch) => LandSource>> = {
  'pad-us': padUs,
  'wi-parcels': wisconsinParcels,
  'mn-metro-parcels': minnesotaParcels,
  'mn-statewide-parcels': minnesotaStatewideParcels,
};

export const DEFAULT_LAND_SOURCES = 'pad-us,wi-parcels,mn-metro-parcels,mn-statewide-parcels';

/** Names the program to the sources, which a web page cannot do. */
export const landFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, headers: { 'user-agent': 'land-lookup' } });
