import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';

test('the image runs on the Node that the tests run on', async () => {
  const read = (path: string) => readFile(new URL(`../../${path}`, import.meta.url), 'utf8');
  const reference = (await read('node.ref')).trim();
  expect(await read('server/Dockerfile')).toContain(`FROM ${reference} AS base\n`);
});
