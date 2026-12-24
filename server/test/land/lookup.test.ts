import { expect, test, vi } from 'vitest';
import { landLookup, type LookupOptions } from '../../src/land/lookup.ts';
import { padUs } from '../../src/land/pad-us.ts';
import type { LandSource, SourceAnswer } from '../../src/land/source.ts';
import { wisconsinParcels } from '../../src/land/wisconsin-parcels.ts';
import { recordingLogger } from '../logs.ts';
import { LANDMARKS } from './landmarks.ts';
import { fetchFrom, replay } from './replay.ts';

const answer: SourceAnswer = { date: '2026-01-01', attribution: 'Someone', records: [] };

function source(lookup: LandSource['lookup'], changes: Partial<LandSource> = {}): LandSource {
  return { id: 'test', name: 'Test', cacheMs: 1000, covers: () => true, lookup, ...changes };
}

const asking = (sources: LandSource[], options?: LookupOptions) =>
  landLookup(sources, recordingLogger().log, options);

test('match, unknown and failed stay apart, and one failure leaves the other sources alone', async () => {
  const fetcher = await replay();
  const broken = await fetchFrom((_request, response) =>
    response.end('{"error":{"code":400,"message":"","details":[]}}'),
  );
  const pad = { id: 'pad-us', name: expect.stringContaining('PAD-US') };
  const wi = { id: 'wi-parcels', name: 'Wisconsin Statewide Parcels' };
  const dated = { date: expect.any(String), attribution: expect.any(String) };

  expect(await asking([padUs(fetcher), wisconsinParcels(fetcher)])(LANDMARKS.capitol)).toEqual([
    { ...pad, status: 'unknown', ...dated },
    { ...wi, status: 'match', ...dated, records: [expect.objectContaining({ county: 'DANE' })] },
  ]);
  expect(await asking([padUs(fetcher), wisconsinParcels(broken)])(LANDMARKS.devilsLake)).toEqual([
    { ...pad, status: 'match', ...dated, records: [expect.anything()] },
    { ...wi, status: 'failed' },
  ]);
});

test('a source that does not answer in time has failed', async () => {
  const silent = padUs(await fetchFrom(() => undefined));
  const stalled = padUs(await fetchFrom((_request, response) => void response.write('{')));
  const results = await asking([silent, stalled], { timeoutMs: 50 })(LANDMARKS.arches);
  expect(results.map(({ status }) => status)).toEqual(['failed', 'failed']);
});

test('a source is not asked where it has no data', async () => {
  const lookup = vi.fn(async () => answer);
  expect(await asking([source(lookup, { covers: () => false })])(LANDMARKS.arches)).toEqual([]);
  expect(lookup).not.toHaveBeenCalled();
});

test('an answer is reused until it expires, also while it is on its way', async () => {
  let now = 0;
  const lookup = vi.fn(async () => answer);
  const ask = asking([source(lookup)], { now: () => now });
  await Promise.all([ask(LANDMARKS.arches), ask(LANDMARKS.arches)]);
  now = 999;
  await ask(LANDMARKS.arches);
  expect(lookup).toHaveBeenCalledTimes(1);
  now = 1000;
  await ask(LANDMARKS.arches);
  expect(lookup).toHaveBeenCalledTimes(2);
});

test('a failure is not reused', async () => {
  const lookup = vi.fn(async () => answer).mockRejectedValueOnce(new Error('down'));
  const ask = asking([source(lookup)]);
  expect(await ask(LANDMARKS.arches)).toMatchObject([{ status: 'failed' }]);
  expect(await ask(LANDMARKS.arches)).toMatchObject([{ status: 'unknown' }]);
});

test('the cache is bounded and drops the oldest answer', async () => {
  const lookup = vi.fn(async () => answer);
  const ask = asking([source(lookup)]);
  for (let i = 0; i <= 1000; i += 1) await ask({ lat: i / 100, lon: 0 });
  expect(lookup).toHaveBeenCalledTimes(1001);
  await ask({ lat: 10, lon: 0 });
  expect(lookup).toHaveBeenCalledTimes(1001);
  await ask({ lat: 0, lon: 0 });
  expect(lookup).toHaveBeenCalledTimes(1002);
});

test('a failure is logged without the position or an owner', async () => {
  const { log, lines } = recordingLogger();
  const lookup = async () => {
    throw new Error('STATE OF WISCONSIN at 43.0747,-89.3842');
  };
  await landLookup([source(lookup)], log)(LANDMARKS.capitol);
  expect(lines.join('')).toContain('land source failed');
  expect(lines.join('')).not.toMatch(/43\.07|89\.38|WISCONSIN/);
});
