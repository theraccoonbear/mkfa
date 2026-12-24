import {
  FIX_FIELDS,
  fixCount,
  MAX_FIXES,
  pieceCount,
  pieceLength,
  type FixPiece,
  type SyncedRecording,
} from '@mkfa/core';
import type { Sql, TransactionSql } from 'postgres';

/** Including deleted ones, whose ids are kept. */
export const MAX_RECORDINGS = 50_000;
/** Fixes and segments of all recordings: 13 800 hours, or 3.8 hours a day for ten years. */
export const MAX_ACCOUNT_SIZE = 50_000_000;
/** An upload that is not complete by then was given up, and nobody can see it. */
const UPLOAD_DAYS = 30;
const PAGE = 500;

export type Refusal =
  'no_account' | 'unknown' | 'deleted' | 'different' | 'misfit' | 'account_full' | 'unknown_cursor';

export interface Changes {
  readonly changes: { readonly id: string; readonly deleted: boolean }[];
  readonly cursor: string;
  readonly more: boolean;
}

interface Row {
  key: string;
  fixes: number;
  complete: boolean;
  deleted: boolean;
}
interface ContentRow {
  started_at: string;
  ended_at: string;
  segments: SyncedRecording['segments'];
}
type PieceRow = Omit<FixPiece, 'time' | 'altitudeAccuracy' | 'speedAccuracy'> & {
  time: string[];
  altitude_accuracy: FixPiece['altitudeAccuracy'];
  speed_accuracy: FixPiece['speedAccuracy'];
};

/** The recordings of the accounts. Nothing here says whether an id belongs to somebody else. */
export class RecordingStore {
  readonly #sql: Sql;

  constructor(sql: Sql) {
    this.#sql = sql;
  }

  /**
   * One write of an account at a time. The lock comes before all others and
   * lasts until the commit, which the order of `change` depends on.
   */
  async #write<T>(account: string, work: (tx: TransactionSql) => Promise<T>) {
    return this.#sql.begin(async (tx): Promise<T | 'no_account'> => {
      const found = await tx`select from accounts where id = ${account} for no key update`;
      return found.length > 0 ? work(tx) : 'no_account';
    });
  }

  /** Begins an upload or tells how far it got: the pieces that are missing. */
  async begin(
    account: string,
    id: string,
    recording: SyncedRecording,
  ): Promise<{ missing: number[] } | Refusal> {
    await this.#sql`
      delete from recordings where key in (
        select key from recordings
        where change is null and created_at < now() - make_interval(days => ${UPLOAD_DAYS})
        for update skip locked)`;
    return this.#write(account, async (tx) => {
      const found = await find(tx, account, id);
      if (found?.deleted) return 'deleted';
      if (found) {
        if (!same(await content(tx, found.key), recording)) return 'different';
        if (found.complete) return { missing: [] };
        const rows = await tx<{ position: number }[]>`
          select position from recording_pieces where recording_key = ${found.key}`;
        const received = new Set(rows.map(({ position }) => position));
        return { missing: positions(found.fixes).filter((n) => !received.has(n)) };
      }
      const { startedAt, endedAt, segments } = recording;
      const fixes = fixCount(segments);
      const size = fixes + segments.length;
      const [used] = await tx<{ full: boolean }[]>`
        select count(*) >= ${MAX_RECORDINGS}::int
          or coalesce(sum(size), 0) + ${size}::int > ${MAX_ACCOUNT_SIZE}::int as full
        from recordings where account_id = ${account}`;
      if (used?.full) return 'account_full';
      await tx`
        insert into recordings (account_id, id, started_at, ended_at, segments, fixes, size)
        values (${account}, ${id}, ${startedAt}, ${endedAt},
          ${JSON.stringify(segments)}::text::jsonb, ${fixes}, ${size})`;
      return { missing: positions(fixes) };
    });
  }

  /** Stores a piece. With the last missing one the recording is complete. */
  async addPiece(
    account: string,
    id: string,
    position: number,
    piece: FixPiece,
  ): Promise<{ complete: boolean } | Refusal> {
    return this.#write(account, async (tx) => {
      const found = await find(tx, account, id);
      if (!found) return 'unknown';
      if (found.deleted) return 'deleted';
      const { key, fixes } = found;
      if (piece.time.length !== pieceLength(fixes, position)) return 'misfit';
      const stored = await pieceOf(tx, key, position);
      if (stored) return same(stored, piece) ? { complete: found.complete } : 'different';
      await tx`
        insert into recording_pieces (recording_key, position, time, lat, lon, accuracy,
          altitude, altitude_accuracy, speed, speed_accuracy)
        values (${key}, ${position}, ${piece.time}, ${piece.lat}, ${piece.lon}, ${piece.accuracy},
          ${piece.altitude}, ${piece.altitudeAccuracy}, ${piece.speed}, ${piece.speedAccuracy})`;
      const [received] = await tx<{ pieces: number }[]>`
        select count(*)::int as pieces from recording_pieces where recording_key = ${key}`;
      const complete = received?.pieces === pieceCount(fixes);
      if (complete) {
        const change = await nextChange(tx, account);
        await tx`update recordings set change = ${change} where key = ${key}`;
      }
      return { complete };
    });
  }

  /** Leaves the id behind, for the other devices and against an upload that comes late. */
  async delete(account: string, id: string): Promise<'deleted' | Refusal> {
    return this.#write(account, async (tx) => {
      const found = await find(tx, account, id);
      if (!found) return 'unknown';
      if (found.deleted) return 'deleted';
      const change = await nextChange(tx, account);
      await tx`delete from recording_pieces where recording_key = ${found.key}`;
      await tx`
        update recordings set deleted = true, change = ${change}, fixes = 0, size = 0,
          started_at = null, ended_at = null, segments = null
        where key = ${found.key}`;
      return 'deleted';
    });
  }

  /** What was completed or deleted after the cursor, oldest first. */
  async changes(account: string, after: string): Promise<Changes | Refusal> {
    const [known] = await this.#sql<{ ahead: boolean }[]>`
      select ${after}::bigint > last_change as ahead from accounts where id = ${account}`;
    if (!known) return 'no_account';
    if (known.ahead) return 'unknown_cursor';
    const rows = await this.#sql<{ id: string; deleted: boolean; change: string }[]>`
      select id, deleted, change from recordings
      where account_id = ${account} and change > ${after}::bigint
      order by change limit ${PAGE + 1}`;
    const page = rows.slice(0, PAGE);
    return {
      changes: page.map(({ id, deleted }) => ({ id, deleted })),
      cursor: page.at(-1)?.change ?? after,
      more: rows.length > PAGE,
    };
  }

  /** A complete recording without its fixes. */
  async recording(account: string, id: string): Promise<SyncedRecording | undefined> {
    const found = await find(this.#sql, account, id);
    return found?.complete && !found.deleted ? content(this.#sql, found.key) : undefined;
  }

  /** A piece of a complete recording. */
  async piece(account: string, id: string, position: number): Promise<FixPiece | undefined> {
    const found = await find(this.#sql, account, id);
    return found?.complete ? pieceOf(this.#sql, found.key, position) : undefined;
  }
}

/**
 * All recordings of an account, in steps: years of them take longer than one
 * statement may. The caller holds the lock on the account.
 */
export async function deleteRecordings(tx: TransactionSql, account: string): Promise<void> {
  const rows = await tx<{ key: string; fixes: number }[]>`
    select key, fixes from recordings where account_id = ${account}`;
  let keys: string[] = [];
  let fixes = 0;
  for (const [i, row] of rows.entries()) {
    keys.push(row.key);
    fixes += row.fixes;
    if (fixes < MAX_FIXES && keys.length < 1000 && i < rows.length - 1) continue;
    await tx`delete from recordings where key = any(${keys}::bigint[])`;
    keys = [];
    fixes = 0;
  }
}

async function find(sql: Sql | TransactionSql, account: string, id: string) {
  const [row] = await sql<Row[]>`
    select key, fixes, change is not null as complete, deleted
    from recordings where account_id = ${account} and id = ${id}`;
  return row;
}

async function content(sql: Sql | TransactionSql, key: string) {
  const [row] = await sql<ContentRow[]>`
    select started_at, ended_at, segments from recordings where key = ${key} and not deleted`;
  return (
    row && {
      startedAt: Number(row.started_at),
      endedAt: Number(row.ended_at),
      segments: row.segments.map(({ cause, startedAt, endedAt, fixes }) => ({
        cause,
        startedAt,
        endedAt,
        fixes,
      })),
    }
  );
}

async function pieceOf(
  sql: Sql | TransactionSql,
  key: string,
  position: number,
): Promise<FixPiece | undefined> {
  const [row] = await sql<PieceRow[]>`
    select time, lat, lon, accuracy, altitude, altitude_accuracy, speed, speed_accuracy
    from recording_pieces where recording_key = ${key} and position = ${position}`;
  if (!row) return undefined;
  const { time, altitude_accuracy: altitudeAccuracy, speed_accuracy: speedAccuracy, ...rest } = row;
  return { ...rest, time: time.map(Number), altitudeAccuracy, speedAccuracy };
}

/** Only while the lock of #write is held. */
async function nextChange(tx: TransactionSql, account: string): Promise<string> {
  const [row] = await tx<{ last_change: string }[]>`
    update accounts set last_change = last_change + 1 where id = ${account} returning last_change`;
  if (!row) throw new Error('the account is locked but gone');
  return row.last_change;
}

const positions = (fixes: number) => Array.from({ length: pieceCount(fixes) }, (_, n) => n);

/** Compared as they are sent, whatever the order of the keys. */
function same<T extends SyncedRecording | FixPiece>(stored: T | undefined, sent: T): boolean {
  const text = (value: T | undefined) =>
    JSON.stringify(value, ['startedAt', 'endedAt', 'segments', 'cause', 'fixes', ...FIX_FIELDS]);
  return text(stored) === text(sent);
}
