import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import type { TransactionSql } from 'postgres';
import type { ServeRole } from './config.ts';
import { SafeError } from './log.ts';

const ITERATIONS = 4096;

/** What PostgreSQL stores for a password (RFC 5803). Sent instead of the password, which statement logs would keep. */
export function scramVerifier(password: string, salt: Buffer = randomBytes(16)): string {
  const salted = pbkdf2Sync(password, salt, ITERATIONS, 32, 'sha256');
  const key = (name: string) => createHmac('sha256', salted).update(name).digest();
  const stored = createHash('sha256').update(key('Client Key')).digest('base64');
  const server = key('Server Key').toString('base64');
  return `SCRAM-SHA-256$${ITERATIONS}:${salt.toString('base64')}$${stored}:${server}`;
}

/** Creates the role that `serve` connects as, or brings an existing one up to date. */
export async function setServeRole(tx: TransactionSql, { user, password }: ServeRole) {
  const found = await tx`select from pg_roles where rolname = ${user}`;
  // These statements take no parameters; readServeRole allows only plain names.
  if (found.length === 0) await tx.unsafe(`create role ${user}`);
  await tx.unsafe(`alter role ${user} login password '${scramVerifier(password)}'`);
  await grantToServeRole(tx, user);
}

/**
 * Gives the role exactly its rights on everything in the schema, so that a
 * migration needs no grants of its own. What belongs to an extension is left alone.
 */
export async function grantToServeRole(tx: TransactionSql, user: string): Promise<void> {
  const [{ database } = { database: '' }] = await tx<{ database: string }[]>`
    select quote_ident(current_database()) as database`;
  await tx.unsafe(`
    revoke create on schema public from public, ${user};
    revoke create, temporary on database ${database} from public, ${user};
    grant usage on schema public to ${user};
    grant connect on database ${database} to ${user}`);

  const relations = await tx<{ name: string; sequence: boolean }[]>`
    select quote_ident(relname) as name, relkind = 'S' as sequence
    from pg_class c
    where relnamespace = 'public'::regnamespace
      and relkind in ('r', 'p', 'v', 'm', 'f', 'S')
      and not exists (
        select from pg_depend
        where classid = 'pg_class'::regclass and objid = c.oid and deptype = 'e'
      )`;
  for (const { name, sequence } of relations) {
    const rights = sequence
      ? 'usage, select'
      : name === 'schema_migrations'
        ? 'select'
        : 'select, insert, update, delete';
    const target = `${sequence ? 'sequence' : 'table'} public.${name}`;
    await tx.unsafe(`
      revoke all on ${target} from ${user};
      grant ${rights} on ${target} to ${user}`);
  }
  await refuseExcessRights(tx, user);
}

/** PostgreSQL only warns when a revoke has no effect, and an existing role may have been set up otherwise. */
async function refuseExcessRights(tx: TransactionSql, user: string): Promise<void> {
  const [rights] = await tx<Record<string, boolean>[]>`
    select
      rolsuper or rolcreaterole or rolcreatedb or rolreplication or rolbypassrls
        as "has role attributes",
      exists (select from pg_auth_members where member = r.oid) as "is a member of a role",
      exists (
        select from pg_shdepend
        where refclassid = 'pg_authid'::regclass and refobjid = r.oid and deptype = 'o'
      ) as "owns objects",
      has_schema_privilege(r.oid, 'public', 'create') as "can create in the schema",
      has_database_privilege(r.oid, current_database(), 'create, temporary')
        as "can create in the database"
    from pg_roles r where rolname = ${user}`;
  const excess = Object.entries(rights ?? { 'does not exist': true }).filter(([, found]) => found);
  if (excess.length > 0) {
    throw new SafeError(`SERVE_USER ${excess.map(([right]) => right).join(', ')}`);
  }
}
