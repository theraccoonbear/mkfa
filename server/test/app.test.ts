import { connect } from 'node:net';
import type { AddressInfo } from 'node:net';
import { expect, onTestFinished, test } from 'vitest';
import { buildApp } from '../src/app.ts';
import type { Readiness } from '../src/readiness.ts';
import { recordingLogger } from './logs.ts';

function app(readiness: () => Promise<Readiness> = async () => 'ok') {
  const recorder = recordingLogger();
  const server = buildApp(recorder.log, readiness);
  onTestFinished(() => server.close());
  return { server, ...recorder };
}

test('readiness decides /readyz and leaves /livez alone', async () => {
  let state: Readiness = 'migrations';
  const { server } = app(async () => state);
  expect((await server.inject('/readyz')).statusCode).toBe(503);
  expect((await server.inject('/readyz')).json()).toEqual({ status: 'migrations' });
  expect((await server.inject('/livez')).statusCode).toBe(200);
  state = 'ok';
  expect((await server.inject('/readyz')).statusCode).toBe(200);
});

test('neither logs nor error responses repeat what a request sent', async () => {
  const { server, lines, records } = app();
  server.post('/echo', () => 'never reached');
  server.get('/broken', () => {
    throw new Error('no match at 43.0747');
  });
  await server.listen({ host: '127.0.0.1', port: 0 });
  const { port } = server.server.address() as AddressInfo;
  const headers = { authorization: 'Bearer SECRET', 'content-type': 'application/json' };
  const send = (path: string, init = {}) =>
    fetch(`http://127.0.0.1:${port}${path}?lat=43.0747&token=SECRET`, { headers, ...init });
  const responses = [
    await send('/nowhere/43.0747'),
    await send('/broken'),
    await send('/echo', { method: 'POST', body: '{"lat": 43.0747 SECRET' }),
  ];
  expect(responses.map((r) => r.status)).toEqual([404, 500, 400]);
  const bodies = await Promise.all(responses.map((r) => r.text()));
  await new Promise((done) =>
    connect(port, '127.0.0.1')
      .on('close', done)
      .on('data', () => undefined)
      .end('GET /43.0747 SECRET\r\n\r\n'),
  );
  expect(lines.join('') + bodies.join('')).not.toMatch(/43\.07|SECRET/);
  expect(records().filter((r) => r.msg === 'request failed')).toHaveLength(2);
  expect(lines.join('')).toContain('"route":"/broken"');
});

test('closing lets an open request finish', async () => {
  let entered = () => {};
  let release: (state: Readiness) => void = () => {};
  const inside = new Promise<void>((resolve) => (entered = resolve));
  const { server } = app(() => {
    entered();
    return new Promise((resolve) => (release = resolve));
  });
  const url = await server.listen({ host: '127.0.0.1', port: 0 });
  const response = fetch(url + '/readyz');
  await inside;
  const closed = server.close();
  release('ok');
  expect((await response).status).toBe(200);
  await closed;
});
