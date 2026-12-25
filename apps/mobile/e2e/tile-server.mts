/**
 * Stands in for the tile server on port 443, for an app whose device takes this
 * machine for it and trusts the certificate. Usage: tile-server.mts DIRECTORY,
 * as filled by tile-certificate.sh.
 */
import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { answer, SERVICE } from './stand-in.mts';

const directory = process.argv[2];
if (!directory) throw new Error('usage: tile-server.mts DIRECTORY');
const read = (name: string) => readFileSync(join(directory, name));
createServer({ key: read('server.key'), cert: read('server.pem') }, (request, response) => {
  const answered = answer(SERVICE + request.url);
  console.log(new Date().toISOString(), answered ? 200 : 404, request.url);
  if (answered) response.writeHead(200, { 'content-type': answered.type }).end(answered.body);
  else response.writeHead(404).end();
})
  .on('tlsClientError', (error) => console.log(new Date().toISOString(), error.message))
  .listen(443, () => console.log('ready'));
