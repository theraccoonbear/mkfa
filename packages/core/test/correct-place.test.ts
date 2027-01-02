import { expect, test } from 'vitest';
import {
  applyCorrections,
  crossPlaces,
  knownKinds,
  knownPosition,
  type Corrections,
  type FoundPlace,
  type KnownFact,
  type PlaceKind,
} from '../src/saved-places/index.ts';

// Made-up places.
const cafe: FoundPlace = { name: 'Oak Cafe', kinds: ['cafe'], lat: 45, lon: -92, source: 'X' };
const shop: FoundPlace = { ...cafe, name: 'Oak Shop', kinds: ['shop'], lat: 46 };
const fact = (source: string, kinds: string[] | null, lat?: number): KnownFact => ({
  ...{ source, kinds, lat: lat ?? null, lon: lat === undefined ? null : -92 },
});
const suggested = {
  ...{ title: 'Oak', facts: [] as KnownFact[], lookup: 'suggested', candidates: [cafe, shop] },
};
const matched = { ...suggested, lookup: 'matched', facts: [fact('data', ['cafe'], 45)] };
const after = (place: typeof suggested, corrections: Corrections) => {
  const { facts, lookup, candidates } = applyCorrections(place, corrections);
  const cross = (kind: PlaceKind) => {
    const choice = { lists: new Set<number>(), kinds: new Set([kind]) };
    const one = { lists: [1], facts, lookup, candidates };
    const groups = crossPlaces([one], { ...choice, listMode: 'any', kindMode: 'any' });
    return Object.entries(groups).find(([, places]) => places.length > 0)?.[0];
  };
  return {
    ...{ kinds: knownKinds(facts), position: knownPosition(facts), lookup, cross },
    names: candidates.map(({ name }) => name),
  };
};

test('without a correction everything is as it was found', () => {
  expect(applyCorrections(matched, {})).toEqual({
    ...{ facts: matched.facts, lookup: 'matched', candidates: [cafe, shop] },
  });
});

test('a confirmed suggestion gives its kinds and its position', () => {
  const second = after(suggested, { match: shop });
  expect(second).toMatchObject({ kinds: ['shop'], position: { lat: 46, lon: -92 } });
  expect(second).toMatchObject({ lookup: 'matched', names: ['Oak Shop', 'Oak Cafe'] });
  expect([second.cross('shop'), second.cross('cafe')]).toEqual(['found', undefined]);
  // Also when a later lookup no longer has it.
  expect(after({ ...suggested, lookup: 'none', candidates: [] }, { match: shop })).toMatchObject({
    ...{ kinds: ['shop'], lookup: 'matched', names: ['Oak Shop'] },
  });
  // Another one replaces a match.
  expect(after(matched, { match: shop }).kinds).toEqual(['shop']);
});

test('the exact position that a place came with stays when a suggestion is confirmed', () => {
  const pinned = { ...suggested, facts: [fact('address', null, 47)] };
  expect(after(pinned, { match: shop }).position).toEqual({ lat: 47, lon: -92 });
});

test('when none of the places found is right, only the name and the map are left', () => {
  const none = after(matched, { match: null });
  expect(none).toMatchObject({ kinds: [], position: undefined, lookup: 'none', names: [] });
  expect(none.cross('cafe')).toBe('unknown');
  const trail = { ...matched, title: 'Oak Trailhead' };
  expect(after(trail, { match: null }).kinds).toEqual(['hike']);
  expect(after({ ...suggested, lookup: 'outside' }, { match: null }).lookup).toBe('outside');
  const saved = { ...matched, facts: [fact('map', ['bar'], 44), ...matched.facts] };
  const rest = after(saved, { match: null });
  expect(rest).toMatchObject({ kinds: ['bar'], position: { lat: 44, lon: -92 } });
});

test('kinds and position of the user replace those of every source, each on its own', () => {
  const all = {
    ...matched,
    facts: [fact('data', ['cafe'], 45), fact('map', ['bar'], 44), fact('user', ['park'], 43)],
  };
  const kinds = after(all, { kinds: ['water'] });
  expect(kinds).toMatchObject({ kinds: ['water'], position: { lat: 43, lon: -92 } });
  expect([kinds.cross('water'), kinds.cross('cafe')]).toEqual(['found', undefined]);
  const moved = after(all, { position: { lat: 48, lon: -90 } });
  expect(moved).toMatchObject({ kinds: ['park'], position: { lat: 48, lon: -90 } });
  const both = after(suggested, { match: shop, kinds: ['bar'], position: { lat: 1, lon: 2 } });
  expect(both).toMatchObject({ kinds: ['bar'], position: { lat: 1, lon: 2 } });
});
