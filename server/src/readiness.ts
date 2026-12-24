import type { Logger } from 'pino';
import { pendingMigrations, type Migration } from './migrations.ts';

/** `ok`, or what the service is waiting for. */
export type Readiness = 'ok' | 'database' | 'migrations';

export async function checkReadiness(
  applied: () => Promise<Map<string, string>>,
  migrations: Migration[],
  log: Logger,
): Promise<Readiness> {
  let found: Map<string, string>;
  try {
    found = await applied();
  } catch (err) {
    log.warn({ err }, 'cannot read the database');
    return 'database';
  }
  try {
    return pendingMigrations(migrations, found).length === 0 ? 'ok' : 'migrations';
  } catch (err) {
    log.error({ err }, 'migrations do not match the database');
    return 'migrations';
  }
}
