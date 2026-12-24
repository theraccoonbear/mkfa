import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, onTestFinished, test } from 'vitest';
import { loadMigrations, pendingMigrations } from '../src/migrations.ts';
import { checkReadiness } from '../src/readiness.ts';
import { recordingLogger } from './logs.ts';

async function directory(files: Record<string, string>): Promise<URL> {
  const path = await mkdtemp(join(tmpdir(), 'migrations-'));
  onTestFinished(() => rm(path, { recursive: true }));
  for (const [name, sql] of Object.entries(files)) await writeFile(join(path, name), sql);
  return pathToFileURL(path + '/');
}

const load = async () =>
  loadMigrations(await directory({ '0002-b.sql': 'select 2', '0001-a.sql': 'select 1' }));

test('the shipped migrations load', async () => {
  expect((await loadMigrations())[0]?.name).toBe('0001-postgis.sql');
});

test('migrations load in number order', async () => {
  expect((await load()).map(({ name, sql }) => [name, sql])).toEqual([
    ['0001-a.sql', 'select 1'],
    ['0002-b.sql', 'select 2'],
  ]);
});

test('a duplicate number or an unexpected file is refused', async () => {
  const twice = await directory({ '0001-a.sql': '', '0001-b.sql': '' });
  await expect(loadMigrations(twice)).rejects.toThrow('two migrations are numbered 0001');
  await expect(loadMigrations(await directory({ 'notes.txt': '' }))).rejects.toThrow('notes.txt');
});

test('pending is what the database lacks; newer entries in the database are ignored', async () => {
  const [a, b] = await load();
  if (!a || !b) throw new Error('two migrations expected');
  const applied = new Map([[a.name, a.checksum]]);
  expect(pendingMigrations([a, b], applied)).toEqual([b]);
  expect(pendingMigrations([a], applied.set('0009-later.sql', 'x'))).toEqual([]);
});

test('a migration changed after it was applied is refused', async () => {
  const [a] = await load();
  if (!a) throw new Error('a migration expected');
  expect(() => pendingMigrations([a], new Map([[a.name, 'other']]))).toThrow('0001-a.sql');
});

test('readiness tells an unreachable database from missing migrations', async () => {
  const migrations = await load();
  const { log } = recordingLogger();
  const all = new Map(migrations.map((m) => [m.name, m.checksum]));
  const check = (applied: () => Promise<Map<string, string>>) =>
    checkReadiness(applied, migrations, log);
  expect(await check(async () => all)).toBe('ok');
  expect(await check(async () => new Map())).toBe('migrations');
  expect(await check(async () => new Map([['0001-a.sql', 'other']]))).toBe('migrations');
  expect(await check(() => Promise.reject(new Error('refused')))).toBe('database');
});
