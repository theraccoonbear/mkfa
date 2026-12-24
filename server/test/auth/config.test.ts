import { expect, test } from 'vitest';
import { readAuthConfig } from '../../src/auth/config.ts';

const env = {
  GITHUB_CLIENT_ID: 'id',
  GITHUB_CLIENT_SECRET: 'secret',
  AUTH_BASE_URL: 'https://api.example.org',
  AUTH_REDIRECTS: 'org.example.mkfa:/signed-in, https://mkfa.example.org/signed-in',
};

test('without keys nothing is offered and nothing else is needed', () => {
  expect(readAuthConfig({}).keys.size).toBe(0);
  expect(readAuthConfig({ GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '' }).keys.size).toBe(0);
});

test('a provider with keys is offered', () => {
  const config = readAuthConfig(env);
  expect([...config.keys]).toEqual([['github', { id: 'id', secret: 'secret' }]]);
  expect(config.redirects).toEqual([
    'org.example.mkfa:/signed-in',
    'https://mkfa.example.org/signed-in',
  ]);
});

test('half a pair of keys is refused by name, without its value', () => {
  expect(() => readAuthConfig({ ...env, GITHUB_CLIENT_ID: '' })).toThrow(
    'set both GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET, or neither',
  );
});

test.each([
  '',
  'api.example.org',
  'http://api.example.org',
  'https://api.example.org/',
  'https://api.example.org/base',
  'https://user@api.example.org',
])('AUTH_BASE_URL=%s is refused', (AUTH_BASE_URL) => {
  expect(() => readAuthConfig({ ...env, AUTH_BASE_URL })).toThrow('AUTH_BASE_URL');
});

test.each([
  '',
  'mkfa:/signed-in',
  'javascript:/x',
  'org.example.mkfa:signed-in',
  'http://mkfa.example.org/',
  'https://*.example.org/',
  'https://mkfa.example.org/?next=x',
  'https://mkfa.example.org/#x',
  'https://mkfa.example.org@evil.example/',
  'https://mkfa.example.org/, /relative',
])('AUTH_REDIRECTS=%s is refused', (AUTH_REDIRECTS) => {
  expect(() => readAuthConfig({ ...env, AUTH_REDIRECTS })).toThrow('AUTH_REDIRECTS');
});

test('plain http is accepted on this machine only', () => {
  const local = {
    ...env,
    AUTH_BASE_URL: 'http://localhost:3000',
    AUTH_REDIRECTS: 'http://127.0.0.1:8081/',
  };
  expect(readAuthConfig(local).baseUrl).toBe('http://localhost:3000');
});
