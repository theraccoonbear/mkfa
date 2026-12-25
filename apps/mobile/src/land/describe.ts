import type { LandRecord, SourceResult } from '@mkfa/core/land';

/** PAD-US's types of owner that are government bodies. Tribal land is not public land. */
const GOVERNMENT = [
  'Federal',
  'State',
  'Regional Agency Special District',
  'Local Government',
  'Territorial',
];

/** Only land held outright counts: everything else can lie over private land. */
function isPublic({ category, owner, manager }: LandRecord): boolean {
  const holder = owner?.type ?? manager?.type;
  return category === 'Fee' && holder !== undefined && GOVERNMENT.includes(holder);
}

/** The answer in a sentence. `undefined` stands for a place that the source does not cover. */
export function headline(result: SourceResult | undefined): string {
  if (!result) return 'Unknown: PAD-US covers only the United States and its territories.';
  switch (result.status) {
    case 'failed':
      return 'The lookup failed, so there is no answer for this place.';
    case 'unknown':
      return 'Unknown: PAD-US has no entry for this place. It has gaps, so the land can be public or private.';
    case 'match':
      return result.records.some(isPublic)
        ? 'Public land, according to PAD-US.'
        : 'Inside a listed area, but PAD-US does not show public ownership here. The land can be private.';
  }
}

const CATEGORIES: Record<string, string> = {
  Fee: 'Owned outright (fee)',
  Easement:
    'Easement: an agreement that limits the use of the land. The land itself can be private.',
  Designation: 'Designation: a status given to an area. Land inside it can be private.',
  'Approved, Proclamation or Extent Boundary':
    'Proclamation or planning boundary: the outer limit of an area. Land inside it can be private.',
  Other: 'Other agreement, such as a lease. The land itself can be private.',
};

export function describeCategory(category: string | undefined): string {
  if (category === undefined) return 'Not known. The land can be private.';
  return CATEGORIES[category] ?? category;
}
