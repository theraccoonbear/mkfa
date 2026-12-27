/**
 * Stands in for the tile servers and the land services on port 443, for an app whose
 * device takes this machine for them and trusts the certificate. Usage: tile-server.mts DIRECTORY
 * [WEEK], with a directory as filled by tile-certificate.sh, and for a map to be kept a `Week` as
 * JSON.
 */
import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { answerDated, type Week } from './dated-stand-in.mts';
import { answerLand } from './land-stand-in.mts';
import { answer, HOST, type Answer } from './stand-in.mts';

const directory = process.argv[2];
if (!directory) throw new Error('usage: tile-server.mts DIRECTORY');
const week: Week | undefined = process.argv[3] && JSON.parse(process.argv[3]);
const read = (name: string) => readFileSync(join(directory, name));
createServer({ key: read('server.key'), cert: read('server.pem') }, async (request, response) => {
  const url = `https://${request.headers.host ?? HOST}${request.url}`;
  let form = '';
  for await (const chunk of request) form += chunk;
  const land = answerLand(url, form);
  const found = week && answerDated(url, week);
  if (found === 'lost') {
    console.log(new Date().toISOString(), 'lost', url);
    request.socket.destroy();
    return;
  }
  const answered: Answer | undefined = land
    ? { type: 'application/json', body: Buffer.from(JSON.stringify(land)) }
    : (found ?? answer(url));
  console.log(new Date().toISOString(), answered ? 200 : 404, url);
  if (answered) {
    const { type, body, modified } = answered;
    response
      .writeHead(200, {
        'content-type': type,
        'content-length': body.length,
        ...(modified && { 'last-modified': modified }),
      })
      .end(body);
  } else response.writeHead(404).end();
})
  .on('tlsClientError', (error) => console.log(new Date().toISOString(), error.message))
  .listen(443, () => console.log('ready'));
