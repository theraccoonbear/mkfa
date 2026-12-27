// The work of the backend's costliest requests on the Workers runtime, one path
// each, with the backend's own validation, land adapter and sign-in (ADR-1055).
// Only for measuring: no sessions, no limits, no error handling.
/* eslint-disable @typescript-eslint/no-non-null-assertion -- indices are within bounds */
import { DurableObject } from 'cloudflare:workers';
import { createHash } from 'node:crypto';
import { deflateRawSync, gunzipSync, inflateRawSync } from 'node:zlib';
import type { D1Database, DurableObjectNamespace } from '@cloudflare/workers-types';
import {
  FIX_FIELDS,
  fixCount,
  isFixPiece,
  isSyncedRecording,
  PIECE_FIXES,
  type FixPiece,
  type SyncedRecording,
} from '../../packages/core/src/recording.ts';
import { padUs } from '../../packages/core/src/land/pad-us.ts';
import type { ProviderId } from '../../server/src/auth/config.ts';
import { createProvider, type Attempt } from '../../server/src/auth/providers.ts';
import { landLookup } from '../../server/src/land/lookup.ts';

interface Env {
  readonly ACCOUNT: DurableObjectNamespace;
  readonly DB: D1Database;
}

const FIELDS = FIX_FIELDS.length;
const PIECE_BYTES = 256 * 1024;
const PACKED_BYTES = FIELDS * PIECE_FIXES * 8;
const SCHEMA = [
  'create table if not exists recordings (id integer primary key, data text not null)',
  'create table if not exists pieces (key integer primary key, data any not null)',
  `create table if not exists fixes (key integer primary key, ${FIX_FIELDS.map((f) => `${f} real`).join(', ')})`,
  'create table if not exists flows (state blob primary key, step text not null) without rowid',
];
const INSERT_PIECE = 'insert or replace into pieces (key, data) values (?, ?)';
const INSERT_FIX = `insert into fixes values (?${', ?'.repeat(FIELDS)})`;
const READ_PIECE = 'select data from pieces where key = ?';

/** One column after the other as doubles; NaN, which JSON cannot hold, stands for null. */
function pack(piece: FixPiece): Uint8Array {
  const packed = new Float64Array(FIELDS * piece.time.length);
  let i = 0;
  for (const field of FIX_FIELDS) for (const value of piece[field]) packed[i++] = value ?? NaN;
  return new Uint8Array(packed.buffer);
}

function unpack(bytes: Uint8Array): FixPiece {
  const packed = new Float64Array(bytes.slice().buffer);
  const length = packed.length / FIELDS;
  return Object.fromEntries(
    FIX_FIELDS.map((field, f) => [
      field,
      Array.from(packed.subarray(f * length, (f + 1) * length), (v) =>
        Number.isNaN(v) ? null : v,
      ),
    ]),
  ) as unknown as FixPiece;
}

/** The first bytes of all numbers, then the second ones: equal bytes meet, and deflate finds them. */
function regroup(bytes: Uint8Array): Uint8Array {
  const count = bytes.length / 8;
  const out = new Uint8Array(bytes.length);
  for (let b = 0; b < 8; b += 1)
    for (let i = 0; i < count; i += 1) out[b * count + i] = bytes[i * 8 + b]!;
  return out;
}

function ungroup(bytes: Uint8Array): Uint8Array {
  const count = bytes.length / 8;
  const out = new Uint8Array(bytes.length);
  for (let b = 0; b < 8; b += 1)
    for (let i = 0; i < count; i += 1) out[i * 8 + b] = bytes[b * count + i]!;
  return out;
}

const FORMS: Record<
  string,
  { write(piece: FixPiece): string | Uint8Array; read(data: never): string }
> = {
  text: { write: (piece) => JSON.stringify(piece, FIX_FIELDS as string[]), read: (data) => data },
  packed: {
    write: pack,
    read: (data: ArrayBuffer) => JSON.stringify(unpack(new Uint8Array(data))),
  },
  deflated: {
    write: (piece) => deflateRawSync(regroup(pack(piece))),
    read: (data: ArrayBuffer) =>
      JSON.stringify(unpack(ungroup(inflateRawSync(new Uint8Array(data))))),
  },
  'text-deflated': {
    write: (piece) => deflateRawSync(JSON.stringify(piece, FIX_FIELDS as string[])),
    read: (data: ArrayBuffer) => inflateRawSync(new Uint8Array(data)).toString(),
  },
};

const json = (text: string) =>
  new Response(text, { headers: { 'content-type': 'application/json' } });
const refused = () => new Response(null, { status: 400 });

async function readPiece(request: Request): Promise<FixPiece | undefined> {
  const piece: unknown = await request.json();
  return isFixPiece(piece) ? piece : undefined;
}

/** The same check for packed numbers, without JSON: every value in the range of its column. */
function isPacked(packed: Float64Array): boolean {
  const length = packed.length / FIELDS;
  if (!Number.isInteger(length) || length < 1 || length > PIECE_FIXES) return false;
  const least = [0, -90, -180, 0, -1e9, 0, 0, 0];
  const most = [Date.UTC(10_000, 0) - 1, 90, 180, 1e9, 1e9, 1e9, 1e9, 1e9];
  for (let f = 0; f < FIELDS; f += 1) {
    for (let i = f * length; i < (f + 1) * length; i += 1) {
      const value = packed[i]!;
      if (Number.isNaN(value) ? f < 3 : value < least[f]! || value > most[f]!) return false;
      if (f === 0 && !Number.isInteger(value)) return false;
    }
  }
  return true;
}

export class Account extends DurableObject<Env> {
  constructor(ctx: ConstructorParameters<typeof DurableObject>[0], env: Env) {
    super(ctx, env);
    for (const statement of SCHEMA) this.ctx.storage.sql.exec(statement);
  }

  #insert(key: string, data: string | Uint8Array): Response {
    const { sql } = this.ctx.storage;
    const { rowsWritten } = sql.exec(INSERT_PIECE, Number(key), data);
    return json(JSON.stringify({ written: rowsWritten, bytes: sql.databaseSize }));
  }

  override async fetch(request: Request): Promise<Response> {
    const { sql } = this.ctx.storage;
    const [, , work = '', form = '', key = '0'] = new URL(request.url).pathname.split('/');
    switch (work) {
      case 'discard':
        await request.arrayBuffer();
        return json('{}');
      case 'store': {
        const piece = await readPiece(request);
        if (!piece) return refused();
        return this.#insert(key, FORMS[form]!.write(piece));
      }
      case 'store-binary': {
        const body = await request.arrayBuffer();
        if (!isPacked(new Float64Array(body))) return refused();
        const bytes = new Uint8Array(body);
        return this.#insert(key, bytes);
      }
      // compressed by the app, checked here and kept as it came
      case 'store-sent': {
        const body = new Uint8Array(await request.arrayBuffer());
        const valid =
          form === 'gzip'
            ? isFixPiece(JSON.parse(gunzipSync(body, { maxOutputLength: PIECE_BYTES }).toString()))
            : isPacked(
                new Float64Array(
                  ungroup(inflateRawSync(body, { maxOutputLength: PACKED_BYTES })).buffer,
                ),
              );
        return valid ? this.#insert(key, body) : refused();
      }
      case 'fixes': {
        const piece = await readPiece(request);
        if (!piece) return refused();
        let written = 0;
        this.ctx.storage.transactionSync(() => {
          for (let i = 0; i < piece.time.length; i += 1) {
            const values = FIX_FIELDS.map((field) => piece[field][i] ?? null);
            written += sql.exec(INSERT_FIX, Number(key) * PIECE_FIXES + i, ...values).rowsWritten;
          }
        });
        return json(JSON.stringify({ written, bytes: sql.databaseSize }));
      }
      case 'piece': {
        const { data } = sql.exec(READ_PIECE, Number(key)).one();
        if (form === 'sent') {
          const headers = { 'content-type': 'application/json', 'content-encoding': 'gzip' };
          return new Response(
            data as ArrayBuffer,
            { headers, encodeBody: 'manual' } as ResponseInit,
          );
        }
        return json(FORMS[form]!.read(data as never));
      }
      case 'begin': {
        const recording: unknown = await request.json();
        if (!isSyncedRecording(recording)) return refused();
        const missing = Array.from(
          { length: Math.ceil(fixCount(recording.segments) / PIECE_FIXES) },
          (_, n) => n,
        );
        sql.exec('insert or replace into recordings values (0, ?)', JSON.stringify(recording));
        return json(JSON.stringify({ missing }));
      }
      // the same content again, which has to be compared
      case 'begin-again': {
        const recording: unknown = await request.json();
        if (!isSyncedRecording(recording)) return refused();
        const { data } = sql.exec('select data from recordings where id = 0').one();
        const same = data === JSON.stringify(recording satisfies SyncedRecording);
        return json(JSON.stringify({ missing: [], same }));
      }
      case 'recording':
        return json(sql.exec('select data from recordings where id = 0').one().data as string);
    }
    return new Response(null, { status: 404 });
  }
}

const KEYS = { id: 'google-client', secret: 'GOOGLE-SECRET' };
const GITHUB = { id: 'github-client', secret: 'GITHUB-SECRET' };
const log = { warn() {} } as unknown as Parameters<typeof landLookup>[1];
const lookup = landLookup([padUs((url, init) => fetch(url, init))], log);
let ready: Promise<unknown> | undefined;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const [, place, work = '', form = '', key = '0'] = url.pathname.split('/');
    switch (place) {
      case 'discard':
        await request.arrayBuffer();
        return json('{}');
      case 'parse':
        await request.json();
        return json('{}');
      case 'validate':
        return (await readPiece(request)) ? json('{}') : refused();
      case 'object':
        // the body goes on unread
        return env.ACCOUNT.getByName(url.searchParams.get('name') ?? 'one').fetch(
          request as never,
        ) as never;
      case 'land': {
        const sources = await lookup(await request.json());
        if (sources.some(({ status }) => status !== 'match'))
          return new Response(null, { status: 502 });
        return json(JSON.stringify({ sources }));
      }
      case 'callback': {
        const { attempt, params, redirectUri } = (await request.json()) as {
          attempt: Attempt;
          params: Record<string, string>;
          redirectUri: string;
        };
        const known = createProvider(
          work as ProviderId,
          work === 'github' ? GITHUB : KEYS,
          redirectUri,
          (u, i) => fetch(u, i),
        );
        const subject = await known.identify(new URLSearchParams(params), attempt);
        return json(JSON.stringify({ subject }));
      }
      case 'd1': {
        ready ??= env.DB.batch(SCHEMA.map((statement) => env.DB.prepare(statement)));
        await ready;
        if (work === 'store') {
          const piece = await readPiece(request);
          if (!piece) return refused();
          const data = FORMS[form]!.write(piece);
          const { meta } = await env.DB.prepare(INSERT_PIECE).bind(Number(key), data).run();
          return json(JSON.stringify({ bytes: meta.size_after, written: meta.rows_written }));
        }
        if (work === 'piece') {
          const data = await env.DB.prepare(READ_PIECE).bind(Number(key)).first('data');
          const bytes = typeof data === 'string' ? data : Uint8Array.from(data as number[]).buffer;
          return json(FORMS[form]!.read(bytes as never));
        }
        if (work === 'session') {
          const token = createHash('sha256')
            .update(request.headers.get('authorization') ?? '')
            .digest();
          await env.DB.prepare('select step from flows where state = ?').bind(token).first();
          return json('{}');
        }
      }
    }
    return new Response(null, { status: 404 });
  },
};
