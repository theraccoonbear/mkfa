import { expect, test } from 'vitest';
import {
  readLogLevel,
  readServeRole,
  readServerConfig,
  requireDatabaseEnv,
} from '../src/config.ts';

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
