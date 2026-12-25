import type { LatLon } from '@mkfa/core';
import {
  landLookup as lookup,
  type LandSource,
  type LookupOptions,
  type SourceResult,
} from '@mkfa/core/land';
import type { FastifyBaseLogger } from 'fastify';

export type { LookupOptions, SourceResult };

/** The shared lookup, with its failures in the log. */
export function landLookup(
  sources: readonly LandSource[],
  log: FastifyBaseLogger,
  options: LookupOptions = {},
): (point: LatLon) => Promise<SourceResult[]> {
  const onFailure = (source: string, err: unknown) =>
    log.warn({ source, err }, 'land source failed');
  return lookup(sources, { ...options, onFailure });
}
