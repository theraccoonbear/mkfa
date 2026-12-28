import type { LandRecord } from '@mkfa/core/land';
import type { Answer } from './useLandLookup';

/** Said beside every answer, and on the About screen. */
export const BOUNDARIES_NOTE =
  'Boundaries are approximate and are not legal boundaries. Signs and rules at the place come first.';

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

const PARCELS = 'the county parcel data';

/** "A, B and C". */
const list = (parts: readonly string[]) =>
  parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;

const nameOf = ({ id }: Answer) => (id === 'pad-us' ? 'PAD-US' : PARCELS);
/** Each once: two parcel sources can cover one place. */
const namesOf = (answers: readonly Answer[]) => [...new Set(answers.map(nameOf))];

/** The answers of all sources in a sentence. A source that has not answered is never "unknown". */
export function headline(answers: readonly Answer[]): string {
  const records = answers.flatMap((answer) => (answer.status === 'match' ? answer.records : []));
  const areas = records.filter(({ kind }) => kind === 'protected-area');
  const parcels = records.filter(({ kind }) => kind === 'parcel');
  const names = [...new Set(parcels.flatMap(({ owner }) => owner?.names ?? []))];
  const publicBy = [
    areas.some(isPublic) && 'PAD-US',
    // Every one, because parcels lie on top of each other where a building has several owners.
    parcels.length > 0 && parcels.every(({ owner }) => owner?.public) && PARCELS,
  ].filter((source) => source !== false);

  if (publicBy.length > 0) return `Public land, according to ${list(publicBy)}.`;
  if (names.length > 3) {
    return `Owned by ${names[0]} and ${names.length - 1} others, according to ${PARCELS}.`;
  }
  if (names.length > 0) return `Owned by ${list(names)}, according to ${PARCELS}.`;
  if (answers.some(({ status }) => status === 'asking')) {
    return 'Asking… This can take up to half a minute.';
  }
  if (areas.length > 0) {
    return 'Inside a listed area, but PAD-US does not show public ownership here. The land can be private.';
  }
  if (parcels.some(({ owner }) => owner?.withheld)) {
    return 'The county does not publish the name of the owner of this parcel.';
  }
  if (parcels.length > 0) return 'The county parcel data has this parcel, but names no owner.';
  const failed = answers.filter(({ status }) => status === 'failed');
  if (failed.length > 0) {
    if (failed.every((answer) => answer.status === 'failed' && answer.offline)) {
      return 'No connection, so there is no answer for this place.';
    }
    return failed.length === answers.length
      ? 'The lookup failed, so there is no answer for this place.'
      : `No answer for this place: the lookup in ${list(namesOf(failed))} failed.`;
  }
  if (answers.length === 0) {
    return 'Unknown: PAD-US covers only the United States and its territories.';
  }
  const unknown = namesOf(answers);
  return `Unknown: ${list(unknown)} ${unknown.length > 1 ? 'have' : 'has'} no entry for this place. The land can be public or private.`;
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
