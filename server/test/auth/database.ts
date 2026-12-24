import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { PGlite } from '@electric-sql/pglite';
import postgres, { type Sql } from 'postgres';
import { loadMigrations } from '../../src/migrations.ts';

/**
 * PostgreSQL in this process, reached over its wire protocol by the client that
 * the server uses. One connection at a time: races are for the stack test.
 * It has no PostGIS, so the migration that enables it is left out.
 */
export async function startDatabase(): Promise<{ sql: Sql; stop: () => Promise<void> }> {
  const db = await PGlite.create();
  for (const { name, sql } of await loadMigrations()) {
    if (name !== '0001-postgis.sql') await db.exec(sql);
  }
  const server = createServer((socket) => {
    let received = Buffer.alloc(0);
    let started = false;
    let queue = Promise.resolve();
    socket.setNoDelay(true);
    socket.on('error', () => socket.destroy());
    socket.on('data', (data) => {
      received = Buffer.concat([received, data]);
      for (;;) {
        // every message but the first has a type byte before its length
        const type = started ? 1 : 0;
        if (received.length < type + 4) return;
        const length = type + received.readInt32BE(type);
        if (received.length < length) return;
        const message = new Uint8Array(received.subarray(0, length));
        received = received.subarray(length);
        started = true;
        queue = queue.then(async () => {
          socket.write(await db.execProtocolRaw(message));
        });
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const sql = postgres({
    host: '127.0.0.1',
    port,
    user: 'postgres',
    database: 'postgres',
    max: 1,
  });
  const stop = async () => {
    await sql.end();
    server.close();
    await db.close();
  };
  return { sql, stop };
}
