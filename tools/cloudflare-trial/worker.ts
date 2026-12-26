// The Worker of the trial on Cloudflare's free plan (#120, ADR-1055): the
// measuring code of tools/cloudflare-fit behind a secret and a total limit.
// Only the work of the account object is reachable: no sign-in, no land lookup.
import { timingSafeEqual } from 'node:crypto';
import type { DurableObjectNamespace } from '@cloudflare/workers-types';
import fit, { Account as Work } from '../cloudflare-fit/worker.ts';
import { MOST_REQUESTS, SECRET_HEADER } from './contract.ts';

interface Env {
  readonly ACCOUNT: DurableObjectNamespace;
  readonly TRIAL_SECRET?: string;
}

const OBJECT_PATHS =
  /^\/object\/(discard|clear|spin\/\d{1,12}|store\/text\/\d|store-sent\/gzip\/\d|begin|begin-again|recording|piece\/sent\/\d)$/;
const CACHE_PATHS = /^\/cache\/(put|match)$/;
/** Never the name of the object that counts. */
const NAMES = /^(new|walk)-[a-z0-9-]{1,40}$/;

const none = () => new Response(null, { status: 404 });

/**
 * How often this isolate has done the same work before, and how often any: the
 * client reads from the live log whether a request really was a first one.
 */
function counter() {
  const before = new Map<string, number>();
  let all = 0;
  return (work: string) => {
    const same = before.get(work) ?? 0;
    before.set(work, same + 1);
    all += 1;
    return { same, all: all - 1 };
  };
}
const inWorker = counter();
const inObjects = counter();
const workOf = (pathname: string) => pathname.split('/').slice(1, 3).join('/');

export class Account extends Work {
  override async fetch(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    const { storage } = this.ctx;
    if (pathname === '/limit') {
      const used = storage.kv.get<number>('used') ?? 0;
      if (used >= MOST_REQUESTS) return new Response('the trial is used up', { status: 429 });
      storage.kv.put('used', used + 1);
      return new Response(null);
    }
    console.log(JSON.stringify(inObjects(workOf(pathname))));
    const [, , work, amount] = pathname.split('/');
    if (work === 'clear') {
      await storage.deleteAll();
      return new Response(null);
    }
    if (work === 'spin') {
      // the clock stands still while code runs, so the length is a number of steps
      let x = 1;
      for (let i = Number(amount); i > 0; i -= 1) x = (Math.imul(x, 48271) + 11) | 0;
      return new Response(String(x));
    }
    return super.fetch(request);
  }
}

function allowed(given: string, secret: string | undefined): boolean {
  if (!secret) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  // compared in any case, so that the time does not tell the length
  return a.length === b.length ? timingSafeEqual(a, b) : !timingSafeEqual(a, a);
}

async function cache(url: URL): Promise<Response> {
  const { default: store } = caches as unknown as { default: Cache };
  const key = `${url.origin}/cached/${url.searchParams.get('name')}`;
  if (url.pathname === '/cache/put') {
    const headers = { 'cache-control': 'max-age=600' };
    await store.put(key, new Response('from the cache', { headers }));
  }
  return new Response(String((await store.match(key)) !== undefined));
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (!allowed(request.headers.get(SECRET_HEADER) ?? '', env.TRIAL_SECRET)) return none();
    try {
      const url = new URL(request.url);
      const { pathname, searchParams } = url;
      const named = NAMES.test(searchParams.get('name') ?? '');
      const known =
        pathname === '/discard' ||
        (named && (OBJECT_PATHS.test(pathname) || CACHE_PATHS.test(pathname)));
      if (!known) return none();
      console.log(JSON.stringify(inWorker(workOf(pathname))));
      const limit = new URL(`/limit?id=${searchParams.get('id')}`, url);
      const counted = await env.ACCOUNT.getByName('limit').fetch(limit.href);
      if (counted.status !== 200) return counted as never;
      if (pathname.startsWith('/cache/')) return await cache(url);
      return await fit.fetch(request, env as never);
    } catch (error) {
      return new Response(String(error), { status: 500 });
    }
  },
};
