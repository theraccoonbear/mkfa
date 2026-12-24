import { STATUS_CODES } from 'node:http';
import { fastify, type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import type { Readiness } from './readiness.ts';

export function buildApp(
  log: FastifyBaseLogger,
  readiness: () => Promise<Readiness>,
): FastifyInstance {
  const app = fastify({ loggerInstance: log });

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

  return app;
}
