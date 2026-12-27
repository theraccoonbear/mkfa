import { readFileSync } from 'node:fs';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { onTestFinished } from 'vitest';

export interface Recording {
  readonly url: string;
  readonly form: string;
  readonly response: unknown;
}

export const recorded = [
  'pad-us',
  'wi-parcels',
  'mn-metro-parcels',
  'mn-statewide-parcels',
].flatMap((id): Recording[] =>
  JSON.parse(readFileSync(new URL(`recordings/${id}.json`, import.meta.url), 'utf8')),
);
const recordings = new Map(recorded.map((r) => [`${r.url} ${r.form}`, r.response]));

/** A fetch whose requests end at `listener` on this machine, wherever they were meant to go. */
export async function fetchFrom(listener: RequestListener): Promise<typeof fetch> {
  const server = createServer(listener);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  onTestFinished(() => {
    server.closeAllConnections();
    server.close();
  });
  const { port } = server.address() as AddressInfo;
  return (input, init) =>
    fetch(`http://127.0.0.1:${port}`, {
      ...init,
      headers: { ...init?.headers, 'x-meant-for': String(input) },
    });
}

/** Answers with what the live service answered to the same request; anything else is a 404. */
export function replay(asked: string[] = []): Promise<typeof fetch> {
  return fetchFrom(async (request, response) => {
    let form = '';
    for await (const chunk of request) form += chunk;
    const url = String(request.headers['x-meant-for']);
    asked.push(url);
    const found = recordings.get(`${url} ${form}`);
    response.statusCode = found === undefined ? 404 : 200;
    response.end(JSON.stringify(found));
  });
}
