import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import type { Logger } from 'pino';
import type { Sql, TransactionSql } from 'postgres';
import type { ServeRole } from './config.ts';
import { SafeError } from './log.ts';
import { grantToServeRole, setServeRole } from './serve-role.ts';

export interface Migration {
  name: string;
  sql: string;
  checksum: string;
}

const DIRECTORY = new URL('../migrations/', import.meta.url);
const UNDEFINED_TABLE = '42P01';
/** Any fixed number: whoever holds it is migrating. */
const LOCK = 7_300_001;

/** The migrations shipped with this code, in the order they apply. */
export async function loadMigrations(directory: URL = DIRECTORY): Promise<Migration[]> {
  const names = (await readdir(directory)).sort();
  const numbers = new Set<string>();
  for (const name of names) {
    const number = /^(\d{4})-[a-z0-9-]+\.sql$/.exec(name)?.[1];
    if (number === undefined) throw new SafeError(`not a migration file name: ${name}`);
    if (numbers.has(number)) throw new SafeError(`two migrations are numbered ${number}`);
    numbers.add(number);
  }
  return Promise.all(
    names.map(async (name) => {
      const sql = await readFile(new URL(name, directory), 'utf8');
      return { name, sql, checksum: createHash('sha256').update(sql).digest('hex') };
    }),
  );
}

/** Name to checksum of what the database has. */
export async function appliedMigrations(sql: Sql | TransactionSql): Promise<Map<string, string>> {
  try {
    const rows = await sql<{ name: string; checksum: string }[]>`
      select name, checksum from schema_migrations`;
    return new Map(rows.map((row) => [row.name, row.checksum]));
  } catch (error) {
    if ((error as { code?: unknown }).code === UNDEFINED_TABLE) return new Map();
    throw error;
  }
}

/** Ones the database has and this code lacks are ignored, so older code runs on a newer schema. */
export function pendingMigrations(
  migrations: Migration[],
  applied: Map<string, string>,
): Migration[] {
  return migrations.filter(({ name, checksum }) => {
    const found = applied.get(name);
    if (found !== undefined && found !== checksum) {
      throw new SafeError(`migration ${name} was changed after it was applied`);
    }
    return found === undefined;
  });
}

/**
 * Sets up the role of `serve` and applies what is pending, each migration in its
 * own transaction together with the grants on what it creates. Safe to run twice at once.
 */
export async function migrate(
  sql: Sql,
  migrations: Migration[],
  role: ServeRole,
  log: Logger,
): Promise<void> {
  const exclusively = <T>(work: (tx: TransactionSql) => Promise<T>) =>
    sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(${LOCK})`;
      return work(tx);
    });

  await exclusively(
    (tx) => tx`
      create table if not exists schema_migrations (
        name text primary key,
        checksum text not null,
        applied_at timestamptz not null default now()
      )`,
  );
  await exclusively((tx) => setServeRole(tx, role));
  let count = 0;
  for (const migration of migrations) {
    const { name, checksum } = migration;
    try {
      const applied = await exclusively(async (tx) => {
        if (pendingMigrations([migration], await appliedMigrations(tx)).length === 0) return false;
        await tx.unsafe(migration.sql);
        await tx`insert into schema_migrations (name, checksum) values (${name}, ${checksum})`;
        await grantToServeRole(tx, role.user);
        return true;
      });
      if (!applied) continue;
    } catch (err) {
      log.error({ err, migration: name }, 'migration failed');
      throw err;
    }
    count += 1;
    log.info({ migration: name }, 'migration applied');
  }
  log.info({ applied: count }, 'database is up to date');
}
