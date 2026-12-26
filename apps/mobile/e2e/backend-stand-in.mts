/**
 * The backend for the tests of signing in: the server's own code on a database in this process,
 * with the providers replaced by the stand-in of the server's tests. Nothing live is asked.
 */
import type { Sql } from 'postgres';
import { buildApp } from '../../../server/src/app.ts';
import type { ProviderId } from '../../../server/src/auth/config.ts';
import { createLogger } from '../../../server/src/log.ts';
import { startDatabase } from '../../../server/test/auth/database.ts';
import { CLIENTS, StandIn } from '../../../server/test/auth/stand-in.ts';

/** Where the browser is sent to sign in. */
export const PROVIDER_PAGES = [
  'https://accounts.google.com/',
  'https://www.facebook.com/',
  'https://github.com/',
];

export interface Backend {
  readonly app: ReturnType<typeof buildApp>;
  readonly sql: Sql;
  /** What the providers do next. */
  readonly providers: StandIn;
  readonly count: (table: 'accounts' | 'sessions' | 'identities') => Promise<number>;
  readonly stop: () => Promise<void>;
}

export async function startBackend(baseUrl: string, redirect: string): Promise<Backend> {
  const { sql, stop } = await startDatabase();
  const providers = new StandIn();
  const app = buildApp(createLogger('silent'), async () => 'ok', {
    auth: {
      config: {
        baseUrl,
        redirects: [redirect],
        keys: new Map(Object.entries(CLIENTS) as [ProviderId, { id: string; secret: string }][]),
      },
      sql,
      fetch: (url, init) => providers.handle(new Request(url, init)),
    },
  });
  await app.ready();
  return {
    app,
    sql,
    providers,
    count: async (table) => Number((await sql`select count(*) from ${sql(table)}`)[0]?.count),
    stop: async () => {
      await app.close();
      await stop();
    },
  };
}
