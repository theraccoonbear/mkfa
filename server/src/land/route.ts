import type { LatLon } from '@mkfa/core';
import type { FastifyInstance } from 'fastify';
import { RateLimiter, type Limit } from '../rate-limit.ts';
import type { SourceResult } from './lookup.ts';

/** Enough for tapping around on a map; the daily limit is what stops copying a source. */
export const LOOKUP_LIMITS: readonly Limit[] = [
  { requests: 30, ms: 60 * 1000 },
  { requests: 500, ms: 24 * 60 * 60 * 1000 },
];

const body = {
  type: 'object',
  required: ['lat', 'lon'],
  properties: {
    lat: { type: 'number', minimum: -90, maximum: 90 },
    lon: { type: 'number', minimum: -180, maximum: 180 },
  },
};

/** POST, because proxies log URLs and the point is a position. */
export function addLandLookup(
  app: FastifyInstance,
  lookup: (point: LatLon) => Promise<SourceResult[]>,
  limits: readonly Limit[] = LOOKUP_LIMITS,
): void {
  const limiter = new RateLimiter(limits);
  app.post<{ Body: LatLon }>(
    '/land/lookup',
    {
      schema: { body },
      bodyLimit: 1024,
      onRequest: async (request, reply) => {
        const wait = limiter.take(request.ip);
        if (wait > 0) {
          return reply.code(429).header('retry-after', wait).send({ error: 'Too Many Requests' });
        }
      },
    },
    async ({ body: { lat, lon } }, reply) => {
      reply.header('cache-control', 'no-store');
      return { sources: await lookup({ lat, lon }) };
    },
  );
}
