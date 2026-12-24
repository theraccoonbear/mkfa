import type { FastifyReply, FastifyRequest } from 'fastify';

export interface Limit {
  readonly requests: number;
  readonly ms: number;
}

const MAX_CLIENTS = 50_000;

/** Counts requests per client in fixed windows, in memory. */
export class RateLimiter {
  readonly #windows: { limit: Limit; start: number; used: Map<string, number> }[];
  readonly #now: () => number;

  constructor(limits: readonly Limit[], now: () => number = Date.now) {
    this.#now = now;
    this.#windows = limits.map((limit) => ({ limit, start: now(), used: new Map() }));
  }

  /** Counts one request. Returns 0 when it is allowed, else the seconds to wait. */
  take(address: string): number {
    const client = clientKey(address);
    const now = this.#now();
    let wait = 0;
    for (const window of this.#windows) {
      const { limit, used } = window;
      if (now - window.start >= limit.ms) {
        window.start = now;
        used.clear();
      }
      if ((used.get(client) ?? 0) >= limit.requests) {
        wait = Math.max(wait, Math.ceil((window.start + limit.ms - now) / 1000));
      }
    }
    if (wait > 0) return wait;
    for (const { used } of this.#windows) {
      const count = used.get(client);
      if (count === undefined && used.size >= MAX_CLIENTS) {
        for (const oldest of used.keys()) {
          used.delete(oldest);
          break;
        }
      }
      used.set(client, (count ?? 0) + 1);
    }
    return 0;
  }
}

/** An onRequest hook that answers 429 to an address above its limits. */
export function limitRequests(limits: readonly Limit[]) {
  const limiter = new RateLimiter(limits);
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const wait = limiter.take(request.ip);
    if (wait > 0) {
      return reply.code(429).header('retry-after', wait).send({ error: 'Too Many Requests' });
    }
  };
}

/** One IPv6 subscriber has a whole /64, so its addresses count as one client. */
function clientKey(address: string): string {
  const mapped = /^::ffff:([\d.]+)$/i.exec(address)?.[1];
  if (mapped) return mapped;
  if (!address.includes(':')) return address;
  const [head = '', tail] = address.toLowerCase().split('::');
  const groups = head.split(':').filter(Boolean);
  if (tail !== undefined) {
    const after = tail.split(':').filter(Boolean);
    groups.push(
      ...Array<string>(Math.max(0, 8 - groups.length - after.length)).fill('0'),
      ...after,
    );
  }
  return groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ''))
    .join(':');
}
