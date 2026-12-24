import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { StandIn } from './stand-in.ts';

// The stand-in as a server of its own, for scripts/stack-test.sh, which gives
// its container the host names of the providers and a certificate for them.
const standIn = new StandIn();
const tls = { key: readFileSync('/tls/key.pem'), cert: readFileSync('/tls/cert.pem') };

createServer(tls, async (request, response) => {
  const url = `https://${request.headers.host}${request.url}`;
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk);
  // so that one container can be several people
  const user = /[?&]login=(\d+)/.exec(url)?.[1];
  if (user) standIn.user = user;
  const { method = 'GET' } = request;
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) headers.set(name, String(value));
  const answer = await standIn.handle(
    new Request(url, {
      method,
      headers,
      ...(method === 'POST' && { body: Buffer.concat(chunks) }),
    }),
  );
  response.writeHead(answer.status, Object.fromEntries(answer.headers));
  response.end(Buffer.from(await answer.arrayBuffer()));
}).listen(443);
