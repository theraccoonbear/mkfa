import type { FastifyCorsOptions } from '@fastify/cors';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AuthConfig } from './config.ts';
import type { AuthStore } from './store.ts';

/** The session of a request, or undefined after answering 401. */
export async function sessionOf(store: AuthStore, request: FastifyRequest, reply: FastifyReply) {
  const [, token = ''] = /^Bearer ([\w-]{43})$/i.exec(request.headers.authorization ?? '') ?? [];
  const account = token && (await store.accountOf(token));
  if (account) return { token, account };
  await reply.code(401).header('www-authenticate', 'Bearer').send({ error: 'Unauthorized' });
  return undefined;
}

/** The web build may be on another origin than the server. */
export function corsFor(config: AuthConfig, methods: string[]): FastifyCorsOptions {
  return {
    origin: config.redirects
      .filter((url) => /^https?:/.test(url))
      .map((url) => new URL(url).origin),
    methods,
    allowedHeaders: ['authorization', 'content-type'],
    maxAge: 600,
  };
}
