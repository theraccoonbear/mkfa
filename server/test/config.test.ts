import { expect, test } from 'vitest';
import { readLogLevel, readServerConfig, requireDatabaseEnv } from '../src/config.ts';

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
