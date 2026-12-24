import { SafeError } from './log.ts';

export interface ServerConfig {
  host: string;
  port: number;
}

type Env = Record<string, string | undefined>;

const LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'];

export function readPort(env: Env): number {
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new SafeError('PORT is not a port');
  return port;
}

export function readServerConfig(env: Env): ServerConfig {
  return { host: env.HOST || '0.0.0.0', port: readPort(env) };
}

export function readLogLevel(env: Env): string {
  const level = env.LOG_LEVEL || 'info';
  if (!LEVELS.includes(level)) throw new SafeError(`LOG_LEVEL is not one of ${LEVELS.join(', ')}`);
  return level;
}

/** The postgres client reads the PG* variables itself but would fall back to defaults for missing ones. */
export function requireDatabaseEnv(env: Env): void {
  const missing = ['PGHOST', 'PGUSER', 'PGPASSWORD', 'PGDATABASE'].filter((name) => !env[name]);
  if (missing.length > 0) throw new SafeError(`not set: ${missing.join(', ')}`);
}
