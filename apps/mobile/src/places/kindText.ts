import { knownKinds } from '@mkfa/core/saved-places';
import { nameOfKind } from './kindNames';
import type { StoredPlace } from './store';

const namesOf = (kinds: readonly string[]) =>
  [...new Set(kinds)].flatMap((kind) => nameOfKind(kind) ?? []).join(', ');

/** The kinds of a place in words, and where they are from or why there are none (ADR-1211). */
export function describeKinds({
  facts,
  lookup,
  candidates,
}: Pick<StoredPlace, 'facts' | 'lookup' | 'candidates'>): {
  readonly kinds: string;
  readonly note: string;
} {
  const kinds = namesOf(knownKinds(facts));
  const [best] = candidates;
  const perhaps = best
    ? ` Perhaps it is “${best.name}”${best.kinds.length > 0 ? ` (${namesOf(best.kinds)})` : ''}, but that is not certain.`
    : '';
  if (lookup === 'matched' && best) {
    return { kinds, note: `Found as “${best.name}” in the data of ${best.source}.` };
  }
  const isFrom = (from: string) =>
    facts.some(({ source, kinds: known }) => source === from && known?.length);
  if (isFrom('user')) return { kinds, note: 'The kind is the one you chose.' };
  if (isFrom('map')) return { kinds, note: 'The kind is from the map.' };
  if (isFrom('name')) {
    return { kinds, note: `The kind is only from the name.${perhaps}` };
  }
  if (kinds !== '') return { kinds, note: '' };
  switch (lookup) {
    case null:
      return { kinds, note: 'Kind not looked up yet.' };
    case 'suggested':
      return { kinds, note: `Kind not known.${perhaps}` };
    case 'outside':
      return { kinds, note: 'Kind not known: it seems to be outside Minnesota and Wisconsin.' };
    case 'position unknown':
      return { kinds, note: `Kind not known, because its position is not.${perhaps}` };
    default:
      return { kinds, note: 'Kind not known: not found in the place data.' };
  }
}
