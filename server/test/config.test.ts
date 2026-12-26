import { expect, test } from 'vitest';
import {
  readLandSources,
  readLogLevel,
  readServeRole,
  readServerConfig,
  readTrustedProxies,
  requireDatabaseEnv,
} from '../src/config.ts';
import { DEFAULT_LAND_SOURCES, LAND_SOURCES } from '../src/land/sources.ts';

test('empty and missing variables take the defaults', () => {
  expect(readServerConfig({ PORT: '' })).toEqual({ host: '0.0.0.0', port: 3000 });
  expect(readLogLevel({})).toBe('info');
});

test.each(['http', '-1', '65536', '80.5'])('PORT=%s is refused', (PORT) => {
  expect(() => readServerConfig({ PORT })).toThrow('PORT');
});

test('an unknown LOG_LEVEL is refused', () => {
  expect(() => readLogLevel({ LOG_LEVEL: 'loud' })).toThrow('LOG_LEVEL');
});

test('missing database settings are all named', () => {
  expect(() => requireDatabaseEnv({ PGHOST: 'db', PGPASSWORD: '' })).toThrow(
    'not set: PGUSER, PGPASSWORD, PGDATABASE',
  );
});

test('every land source is used unless LAND_SOURCES says otherwise', () => {
  const read = (env: Record<string, string>) =>
    readLandSources(env, Object.keys(LAND_SOURCES), DEFAULT_LAND_SOURCES);
  expect(read({ LAND_SOURCES: '' })).toEqual(Object.keys(LAND_SOURCES));
  expect(read({ LAND_SOURCES: 'pad-us, wi-parcels' })).toEqual(['pad-us', 'wi-parcels']);
  expect(() => read({ LAND_SOURCES: 'toString' })).toThrow('LAND_SOURCES');
});

test('TRUSTED_PROXIES takes addresses and ranges, and refuses the rest', () => {
  expect(readTrustedProxies({})).toEqual([]);
  expect(readTrustedProxies({ TRUSTED_PROXIES: '172.18.0.1, fd00::/8' })).toHaveLength(2);
  for (const TRUSTED_PROXIES of ['true', '0.0.0.0/0', '10.0.0.0/33', '10.0.0.0/8/1', '1']) {
    expect(() => readTrustedProxies({ TRUSTED_PROXIES })).toThrow('TRUSTED_PROXIES');
  }
});

test('the serve role needs a password and a plain name', () => {
  expect(() => readServeRole({ SERVE_USER: 'a', SERVE_PASSWORD: '' })).toThrow(
    'not set: SERVE_PASSWORD',
  );
  for (const SERVE_USER of ['a"b', 'a b', 'A', 'a;b', 'a\n', 'a'.repeat(64)]) {
    expect(() => readServeRole({ SERVE_USER, SERVE_PASSWORD: 'x' })).toThrow('SERVE_USER');
  }
  expect(readServeRole({ SERVE_USER: 'mkfa_serve', SERVE_PASSWORD: "'x" })).toEqual({
    user: 'mkfa_serve',
    password: "'x",
  });
});
