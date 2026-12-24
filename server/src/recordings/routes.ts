import cors from '@fastify/cors';
import { isFixPiece, isSyncedRecording } from '@mkfa/core';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Sql } from 'postgres';
import type { AuthConfig } from '../auth/config.ts';
import { corsFor, sessionOf } from '../auth/session.ts';
import { AuthStore } from '../auth/store.ts';
import { limitRequests, type Limit } from '../rate-limit.ts';
import { RecordingStore, type Refusal } from './store.ts';

declare module 'fastify' {
  interface FastifyRequest {
    /** Whose session it is; set for everything under /recordings. */
    account: string;
  }
}

/** Per client address. 12 hours are 45 requests, so a minute moves 160 hours. */
export const RECORDING_LIMITS: readonly Limit[] = [{ requests: 600, ms: 60 * 1000 }];

/** Above the longest JSON of 5000 segments, and of 1000 fixes with every digit a double can need. */
const RECORDING_BYTES = 512 * 1024;
const PIECE_BYTES = 256 * 1024;

// Version 4 is random; the others can tell a time or a device.
const id = {
  type: 'string',
  pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',
};
const position = { type: 'string', pattern: '^(0|[1-9][0-9]{0,2})$' };
const cursor = { type: 'string', pattern: '^(0|[1-9][0-9]{0,17})$' };

const ANSWERS: Record<Refusal, [status: number, error: string, reason?: string]> = {
  no_account: [401, 'Unauthorized'],
  unknown: [404, 'Not Found'],
  deleted: [410, 'Gone'],
  misfit: [400, 'Bad Request'],
  different: [409, 'Conflict', 'different'],
  account_full: [409, 'Conflict', 'account_full'],
  unknown_cursor: [409, 'Conflict', 'unknown_cursor'],
};

function refuse(reply: FastifyReply, refusal: Refusal) {
  const [status, error, reason] = ANSWERS[refusal];
  return reply.code(status).send({ error, ...(reason && { reason }) });
}

/** Upload and download of recordings under /recordings (ADR-1043). */
export function addRecordings(app: FastifyInstance, config: AuthConfig, sql: Sql): void {
  const sessions = new AuthStore(sql);
  const store = new RecordingStore(sql);

  app.register(
    async (api) => {
      await api.register(cors, corsFor(config, ['GET', 'PUT', 'DELETE']));
      api.decorateRequest('account', '');
      api.addHook('onRequest', limitRequests(RECORDING_LIMITS));
      // before the body is read, so that only a signed-in client can send a large one
      api.addHook('onRequest', async (request, reply) => {
        reply.header('cache-control', 'no-store');
        const session = await sessionOf(sessions, request, reply);
        if (!session) return reply;
        request.account = session.account;
      });

      api.get<{ Querystring: { after?: string } }>(
        '/',
        { schema: { querystring: { type: 'object', properties: { after: cursor } } } },
        async ({ account, query }, reply) => {
          const result = await store.changes(account, query.after ?? '0');
          return typeof result === 'string' ? refuse(reply, result) : result;
        },
      );

      const params = { type: 'object', required: ['id'], properties: { id } };
      api.put<{ Params: { id: string } }>(
        '/:id',
        { schema: { params }, bodyLimit: RECORDING_BYTES },
        async ({ account, params, body }, reply) => {
          if (!isSyncedRecording(body)) return refuse(reply, 'misfit');
          const result = await store.begin(account, params.id, body);
          return typeof result === 'string' ? refuse(reply, result) : result;
        },
      );

      api.get<{ Params: { id: string } }>(
        '/:id',
        { schema: { params } },
        async ({ account, params }, reply) =>
          (await store.recording(account, params.id)) ?? refuse(reply, 'unknown'),
      );

      api.delete<{ Params: { id: string } }>(
        '/:id',
        { schema: { params } },
        async ({ account, params }, reply) => {
          const result = await store.delete(account, params.id);
          return result === 'deleted' ? reply.code(204).send() : refuse(reply, result);
        },
      );

      const pieceParams = {
        type: 'object',
        required: ['id', 'position'],
        properties: { id, position },
      };
      api.put<{ Params: { id: string; position: string } }>(
        '/:id/pieces/:position',
        { schema: { params: pieceParams }, bodyLimit: PIECE_BYTES },
        async ({ account, params, body }, reply) => {
          if (!isFixPiece(body)) return refuse(reply, 'misfit');
          const result = await store.addPiece(account, params.id, Number(params.position), body);
          return typeof result === 'string' ? refuse(reply, result) : result;
        },
      );

      api.get<{ Params: { id: string; position: string } }>(
        '/:id/pieces/:position',
        { schema: { params: pieceParams } },
        async ({ account, params }, reply) =>
          (await store.piece(account, params.id, Number(params.position))) ??
          refuse(reply, 'unknown'),
      );
    },
    { prefix: '/recordings' },
  );
}
