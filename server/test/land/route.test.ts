import { expect, onTestFinished, test } from 'vitest';
import { buildApp, type AppOptions } from '../../src/app.ts';
import { wisconsinParcels } from '../../src/land/wisconsin-parcels.ts';
import { recordingLogger } from '../logs.ts';
import { LANDMARKS } from './landmarks.ts';
import { replay } from './replay.ts';

function app(options?: AppOptions) {
  const recorder = recordingLogger();
  const server = buildApp(recorder.log, async () => 'ok', options);
  onTestFinished(() => server.close());
  const ask = (payload: string | object, headers = {}) =>
    server.inject({ method: 'POST', url: '/land/lookup', payload, headers });
  return { ask, ...recorder };
}

test('a lookup answers by source; its logs hold neither position nor owner', async () => {
  const { ask, lines } = app({ landSources: [wisconsinParcels(await replay())] });
  const response = await ask(LANDMARKS.capitol);
  expect(response.statusCode).toBe(200);
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.json()).toMatchObject({
    sources: [{ status: 'match', records: [{ owner: { names: ['STATE OF WISCONSIN'] } }] }],
  });
  expect(lines.join('')).toContain('"route":"/land/lookup"');
  expect(lines.join('')).not.toMatch(/43\.07|89\.38|STATE OF/);
});

test.each([
  {},
  { lat: 43 },
  { lat: null, lon: 0 },
  { lat: '43', lon: 0 },
  { lat: 90.1, lon: 0 },
  { lat: 0, lon: -181 },
])('%j is not a point', async (payload) => {
  const response = await app().ask(payload);
  expect(response.statusCode).toBe(400);
  expect(response.json()).toEqual({ error: 'Bad Request' });
});

test('the limit counts clients, and a client cannot invent an address', async () => {
  const { ask } = app();
  const point = { lat: 0, lon: 0 };
  const from = (address: string) => ask(point, { 'x-forwarded-for': address });
  for (let i = 0; i < 30; i += 1) expect((await from(`192.0.2.${i}`)).statusCode).toBe(200);
  const refused = await from('192.0.2.99');
  expect(refused.statusCode).toBe(429);
  expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
});

test('behind a trusted proxy each forwarded address has its own limit', async () => {
  const { ask } = app({ trustedProxies: ['127.0.0.0/8'] });
  const from = (address: string) => ask({ lat: 0, lon: 0 }, { 'x-forwarded-for': address });
  for (let i = 0; i < 30; i += 1) await from('192.0.2.1');
  // what the client itself sent stands before the address that the proxy adds
  expect((await from('198.51.100.7, 192.0.2.1')).statusCode).toBe(429);
  expect((await from('192.0.2.2')).statusCode).toBe(200);
});
