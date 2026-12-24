import { STATUS_CODES } from 'node:http';
import { fastify, type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import { addAuth, type AuthOptions } from './auth/routes.ts';
import { landLookup } from './land/lookup.ts';
import { addLandLookup } from './land/route.ts';
import type { LandSource } from './land/source.ts';
import type { Readiness } from './readiness.ts';
import { addRecordings } from './recordings/routes.ts';

export interface AppOptions {
  readonly landSources?: readonly LandSource[];
  /** Addresses whose X-Forwarded-For names the client; without them it is ignored. */
  readonly trustedProxies?: readonly string[];
  readonly auth?: AuthOptions;
}

export function buildApp(
  log: FastifyBaseLogger,
  readiness: () => Promise<Readiness>,
  { landSources = [], trustedProxies = [], auth }: AppOptions = {},
): FastifyInstance {
  const app = fastify({
    loggerInstance: log,
    trustProxy: trustedProxies.length > 0 && [...trustedProxies],
    // coercion would read a null or empty coordinate as 0
    ajv: { customOptions: { coerceTypes: false } },
  });

  // Fastify's own handlers put the URL and error messages in logs and responses.
  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: STATUS_CODES[404] }));
  app.setErrorHandler((err, request, reply) => {
    const given = (err as { statusCode?: number }).statusCode ?? 500;
    const status = given >= 400 && given < 500 ? given : 500;
    request.log[status === 500 ? 'error' : 'info']({ err }, 'request failed');
    return reply.code(status).send({ error: STATUS_CODES[status] });
  });

  // Probes arrive every few seconds, so only their failures are logged.
  const probe = { logLevel: 'warn' } as const;
  app.get('/livez', probe, () => ({ status: 'ok' }));
  app.get('/readyz', probe, async (_request, reply) => {
    const status = await readiness();
    return reply.code(status === 'ok' ? 200 : 503).send({ status });
  });

  addLandLookup(app, landLookup(landSources, log));
  if (auth) {
    addAuth(app, auth);
    addRecordings(app, auth.config, auth.sql);
  }

  return app;
}
