import postgres from 'postgres';
import { buildApp } from './app.ts';
import { readAuthConfig } from './auth/config.ts';
import {
  readLandSources,
  readLogLevel,
  readPort,
  readServeRole,
  readServerConfig,
  readTrustedProxies,
  requireDatabaseEnv,
} from './config.ts';
import { DEFAULT_LAND_SOURCES, LAND_SOURCES, landFetch } from './land/sources.ts';
import { createLogger, SafeError } from './log.ts';
import { appliedMigrations, loadMigrations, migrate } from './migrations.ts';
import { checkReadiness } from './readiness.ts';

/** Under the 10 s that Docker waits before it kills the container. */
const SHUTDOWN_MS = 8000;
/** Seconds, as the postgres client takes them. */
const DATABASE_TIMEOUT = 2;

let log = createLogger('info');

async function serve(): Promise<void> {
  const { host, port } = readServerConfig(process.env);
  const trustedProxies = readTrustedProxies(process.env);
  const landSources = readLandSources(
    process.env,
    Object.keys(LAND_SOURCES),
    DEFAULT_LAND_SOURCES,
  ).flatMap((id) => LAND_SOURCES[id]?.(landFetch) ?? []);
  const authConfig = readAuthConfig(process.env);
  requireDatabaseEnv(process.env);
  const migrations = await loadMigrations();
  const sql = postgres({
    connect_timeout: DATABASE_TIMEOUT,
    query_timeout: DATABASE_TIMEOUT,
    onnotice: false,
  });
  const app = buildApp(log, () => checkReadiness(() => appliedMigrations(sql), migrations, log), {
    landSources,
    trustedProxies,
    auth: { config: authConfig, sql },
  });

  let stopping = false;
  const stop = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    log.info({ signal }, 'stopping');
    setTimeout(() => {
      log.error('requests still open at the shutdown deadline');
      process.exit(1);
    }, SHUTDOWN_MS).unref();
    await app.close();
    await sql.end({ timeout: DATABASE_TIMEOUT });
    log.info('stopped');
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  await app.listen({ host, port });
}

async function runMigrations(): Promise<void> {
  requireDatabaseEnv(process.env);
  const role = readServeRole(process.env);
  const sql = postgres({ max: 1, connect_timeout: 10, onnotice: false });
  try {
    await migrate(sql, await loadMigrations(), role, log);
  } finally {
    await sql.end();
  }
}

/** For container health checks: the image has no curl. */
async function healthcheck(path = '/livez'): Promise<void> {
  const response = await fetch(`http://127.0.0.1:${readPort(process.env)}${path}`, {
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new SafeError(`health check answered ${response.status}`);
}

function fail(err: unknown): never {
  log.fatal({ err }, 'exiting');
  process.exit(1);
}

// Node would print the message and stack of an uncaught error unfiltered.
process.on('uncaughtException', fail);
try {
  log = createLogger(readLogLevel(process.env));
  const [command = 'serve', ...args] = process.argv.slice(2);
  if (command === 'serve') await serve();
  else if (command === 'migrate') await runMigrations();
  else if (command === 'healthcheck') await healthcheck(args[0]);
  else throw new SafeError('usage: serve | migrate | healthcheck [PATH]');
} catch (err) {
  fail(err);
}
