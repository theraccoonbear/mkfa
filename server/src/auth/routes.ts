import cors from '@fastify/cors';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Sql } from 'postgres';
import { RateLimiter, type Limit } from '../rate-limit.ts';
import { PROVIDERS, type AuthConfig, type ProviderId } from './config.ts';
import { createProvider, isDenial } from './providers.ts';
import { AuthStore } from './store.ts';

export interface AuthOptions {
  readonly config: AuthConfig;
  readonly sql: Sql;
  /** How the providers are reached; replaced in tests. */
  readonly fetch?: typeof fetch;
}

/** New attempts per client. People behind one shared address share it. */
export const START_LIMITS: readonly Limit[] = [
  { requests: 20, ms: 60 * 1000 },
  { requests: 200, ms: 24 * 60 * 60 * 1000 },
];
/** All other requests here; a sign-in takes three of them. */
export const AUTH_LIMITS: readonly Limit[] = [{ requests: 120, ms: 60 * 1000 }];

const secret = { type: 'string', pattern: '^[A-Za-z0-9_-]{43}$' };
const provider = { enum: PROVIDERS };
const object = (properties: Record<string, object>, optional: string[] = []) => ({
  type: 'object',
  required: Object.keys(properties).filter((name) => !optional.includes(name)),
  properties,
});
const newFlow = object(
  {
    provider,
    redirect_uri: { type: 'string', maxLength: 500 },
    code_challenge: secret,
    state: { type: 'string', pattern: '^[A-Za-z0-9_-]{22,128}$' },
    link: { type: 'boolean' },
  },
  ['link'],
);
const collect = object({
  code: secret,
  code_verifier: { type: 'string', pattern: '^[A-Za-z0-9._~-]{43,128}$' },
});

interface NewFlowBody {
  provider: ProviderId;
  redirect_uri: string;
  code_challenge: string;
  state: string;
  link?: boolean;
}
interface CollectBody {
  code: string;
  code_verifier: string;
}

/** Sign-in, sessions and accounts under /auth (ADR-1014). */
export function addAuth(app: FastifyInstance, { config, sql, fetch }: AuthOptions): void {
  const store = new AuthStore(sql);
  const callback = (id: ProviderId) => `${config.baseUrl}/auth/callback/${id}`;
  const providers = new Map(
    [...config.keys].map(([id, keys]) => [id, createProvider(id, keys, callback(id), fetch)]),
  );
  // Browsers keep a __Host- cookie from being set by other hosts, but only over https.
  const secure = config.baseUrl.startsWith('https:');
  const cookieName = secure ? '__Host-mkfa-sign-in' : 'mkfa-sign-in';
  const cookie = (value: string, seconds: number) =>
    `${cookieName}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;

  const limit = (limits: readonly Limit[]) => {
    const limiter = new RateLimiter(limits);
    return async (request: FastifyRequest, reply: FastifyReply) => {
      const wait = limiter.take(request.ip);
      if (wait > 0) {
        return reply.code(429).header('retry-after', wait).send({ error: 'Too Many Requests' });
      }
    };
  };
  const bad = (reply: FastifyReply) => reply.code(400).send({ error: 'Bad Request' });
  const conflict = (reply: FastifyReply, reason: string) =>
    reply.code(409).send({ error: 'Conflict', reason });

  /** The session of a request, or undefined after answering 401. */
  const session = async (request: FastifyRequest, reply: FastifyReply) => {
    const [, token = ''] = /^Bearer ([\w-]{43})$/i.exec(request.headers.authorization ?? '') ?? [];
    const account = token && (await store.accountOf(token));
    if (account) return { token, account };
    await reply.code(401).header('www-authenticate', 'Bearer').send({ error: 'Unauthorized' });
    return undefined;
  };

  app.register(
    async (auth) => {
      // The web build may be on another origin than the server.
      await auth.register(cors, {
        origin: config.redirects
          .filter((url) => /^https?:/.test(url))
          .map((u) => new URL(u).origin),
        methods: ['GET', 'POST', 'DELETE'],
        allowedHeaders: ['authorization', 'content-type'],
        maxAge: 600,
      });
      auth.addHook('onRequest', async (_request, reply) => {
        reply.header('cache-control', 'no-store').header('referrer-policy', 'no-referrer');
      });
      const starting = { onRequest: limit(START_LIMITS), bodyLimit: 2048 };
      const limited = { onRequest: limit(AUTH_LIMITS), bodyLimit: 2048 };
      // a HEAD request must not use up a step
      const step = { ...limited, exposeHeadRoute: false };

      auth.get('/providers', limited, () => ({ providers: [...providers.keys()] }));

      auth.post<{ Body: NewFlowBody }>(
        '/flows',
        { ...starting, schema: { body: newFlow } },
        async (request, reply) => {
          const { provider: id, redirect_uri, code_challenge, state, link } = request.body;
          if (!providers.has(id) || !config.redirects.includes(redirect_uri)) return bad(reply);
          let linkTo: string | undefined;
          if (link) {
            const signedIn = await session(request, reply);
            if (!signedIn) return reply;
            linkTo = signedIn.account;
          }
          const ticket = await store.createFlow({
            provider: id,
            redirectUri: redirect_uri,
            challenge: code_challenge,
            state,
            linkTo,
          });
          return reply.code(201).send({ url: `${config.baseUrl}/auth/flows/${ticket}` });
        },
      );

      // Without a flow there is no address of the app to return to.
      const lost = (reply: FastifyReply) =>
        reply
          .code(400)
          .type('text/plain; charset=utf-8')
          .send('This sign-in has expired or was begun elsewhere. Return to mkfa and try again.');

      auth.get<{ Params: { ticket: string } }>('/flows/:ticket', step, async (request, reply) => {
        const flow = await store.openFlow(request.params.ticket);
        const url = flow && (await providers.get(flow.provider)?.authorizationUrl(flow.attempt));
        if (!url) return lost(reply);
        return reply.header('set-cookie', cookie(flow.browser, 600)).redirect(url, 303);
      });

      auth.get<{ Params: { provider: string } }>(
        '/callback/:provider',
        { ...step, schema: { params: object({ provider }) } },
        async (request, reply) => {
          const id = request.params.provider as ProviderId;
          const params = new URL(request.raw.url ?? '', 'http://localhost').searchParams;
          const cookies = (request.headers.cookie ?? '').split('; ');
          const browser = cookies.find((c) => c.startsWith(`${cookieName}=`));
          const flow =
            browser &&
            (await store.returnFlow(
              id,
              params.get('state') ?? '',
              browser.slice(cookieName.length + 1),
            ));
          const known = providers.get(id);
          if (!flow || !known) return lost(reply);

          const answer = new URLSearchParams({ state: flow.appState });
          try {
            await store.identifyFlow(flow.code, await known.identify(params, flow.attempt));
            answer.set('code', flow.code);
          } catch (err) {
            await store.dropFlow(flow.code);
            const denied = isDenial(err);
            if (!denied) request.log.warn({ err, provider: id }, 'sign-in failed');
            answer.set('error', denied ? 'access_denied' : 'sign_in_failed');
          }
          return reply
            .header('set-cookie', cookie('', 0))
            .redirect(`${flow.redirectUri}?${answer}`, 303);
        },
      );

      auth.post<{ Body: CollectBody }>(
        '/sessions',
        { ...limited, schema: { body: collect } },
        async ({ body }, reply) => {
          const token = await store.signIn(body.code, body.code_verifier);
          return token ? reply.code(201).send({ token }) : bad(reply);
        },
      );

      auth.delete('/session', limited, async (request, reply) => {
        const signedIn = await session(request, reply);
        if (!signedIn) return reply;
        await store.signOut(signedIn.token);
        return reply.code(204).send();
      });

      auth.delete('/sessions', limited, async (request, reply) => {
        const signedIn = await session(request, reply);
        if (!signedIn) return reply;
        await store.signOutEverywhere(signedIn.account);
        return reply.code(204).send();
      });

      auth.get('/account', limited, async (request, reply) => {
        const signedIn = await session(request, reply);
        if (!signedIn) return reply;
        return { providers: await store.linkedProviders(signedIn.account) };
      });

      auth.delete('/account', limited, async (request, reply) => {
        const signedIn = await session(request, reply);
        if (!signedIn) return reply;
        await store.deleteAccount(signedIn.account);
        return reply.code(204).send();
      });

      auth.post<{ Body: CollectBody }>(
        '/account/providers',
        { ...limited, schema: { body: collect } },
        async (request, reply) => {
          const signedIn = await session(request, reply);
          if (!signedIn) return reply;
          const { code, code_verifier } = request.body;
          const result = await store.link(signedIn.account, code, code_verifier);
          if (!result) return bad(reply);
          return result === 'linked' ? reply.code(204).send() : conflict(reply, result);
        },
      );

      auth.delete<{ Params: { provider: string } }>(
        '/account/providers/:provider',
        { ...limited, schema: { params: object({ provider }) } },
        async (request, reply) => {
          const signedIn = await session(request, reply);
          if (!signedIn) return reply;
          const id = request.params.provider as ProviderId;
          const result = await store.unlink(signedIn.account, id);
          if (result === 'not_linked') return reply.code(404).send({ error: 'Not Found' });
          return result === 'unlinked' ? reply.code(204).send() : conflict(reply, result);
        },
      );
    },
    { prefix: '/auth' },
  );
}
