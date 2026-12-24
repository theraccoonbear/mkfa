import { isIP } from 'node:net';
import { SafeError } from './log.ts';

export interface ServerConfig {
  host: string;
  port: number;
}

/** The role `serve` connects as, which `migrate` maintains. */
export interface ServeRole {
  user: string;
  password: string;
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

const list = (value: string) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

/** Ids of the land sources to ask, out of the known ones. */
export function readLandSources(env: Env, known: readonly string[], fallback: string): string[] {
  const ids = [...new Set(list(env.LAND_SOURCES || fallback))];
  if (!ids.every((id) => known.includes(id))) {
    throw new SafeError(`LAND_SOURCES is not a list of ${known.join(', ')}`);
  }
  return ids;
}

/** Addresses and CIDR ranges of the proxies in front of the server. */
export function readTrustedProxies(env: Env): string[] {
  const proxies = list(env.TRUSTED_PROXIES || '');
  const valid = proxies.every((proxy) => {
    const [address = '', bits, ...rest] = proxy.split('/');
    const size = isIP(address) === 4 ? 32 : 128;
    // a range of all addresses would let every client name its own
    const range = bits === undefined || (/^\d+$/.test(bits) && +bits > 0 && +bits <= size);
    return isIP(address) !== 0 && range && rest.length === 0;
  });
  if (!valid) throw new SafeError('TRUSTED_PROXIES is not a list of addresses and CIDR ranges');
  return proxies;
}

/** The postgres client reads the PG* variables itself but would fall back to defaults for missing ones. */
export function requireDatabaseEnv(env: Env): void {
  requireEnv(env, ['PGHOST', 'PGUSER', 'PGPASSWORD', 'PGDATABASE']);
}

export function readServeRole(env: Env): ServeRole {
  requireEnv(env, ['SERVE_USER', 'SERVE_PASSWORD']);
  const { SERVE_USER: user = '', SERVE_PASSWORD: password = '' } = env;
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(user)) {
    throw new SafeError('SERVE_USER is not lower-case letters, digits and underscores');
  }
  return { user, password };
}

function requireEnv(env: Env, names: string[]): void {
  const missing = names.filter((name) => !env[name]);
  if (missing.length > 0) throw new SafeError(`not set: ${missing.join(', ')}`);
}
