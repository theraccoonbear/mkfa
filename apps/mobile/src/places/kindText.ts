import { CORRECTION, knownKinds, knownPosition } from '@mkfa/core/saved-places';
import { nameOfKind } from './kindNames';
import type { StoredCandidate, StoredPlace } from './store';

export const namesOf = (kinds: readonly string[]) =>
  [...new Set(kinds)].flatMap((kind) => nameOfKind(kind) ?? []).join(', ');

type Described = Pick<StoredPlace, 'facts' | 'lookup' | 'candidates' | 'corrections'>;

const isFrom = ({ facts }: Described, ...from: readonly string[]) =>
  facts.some(({ source, kinds }) => from.includes(source) && kinds?.length);

/** What a place may be, where that would say more than is known: to be confirmed by the user. */
export function suggestionOf(place: Described): StoredCandidate | undefined {
  const { lookup, candidates, corrections, facts } = place;
  if (corrections.match !== undefined || lookup === 'matched') return undefined;
  const isKnown = isFrom(place, 'user', 'map', CORRECTION) && knownPosition(facts) !== undefined;
  return isKnown ? undefined : candidates[0];
}

/** The kinds of a place in words, and where they are from or why there are none (ADR-1211). */
export function describeKinds(place: Described): { readonly kinds: string; readonly note: string } {
  const { facts, corrections } = place;
  const parts = [kindNote(place)];
  const [best] = place.candidates;
  if (corrections.match && best) {
    parts.unshift(`You confirmed that it is “${best.name}” in the data of ${best.source}.`);
  }
  if (corrections.match === null) parts.unshift('You said that it is none of the places found.');
  if (corrections.position) parts.push('You set the position.');
  return { kinds: namesOf(knownKinds(facts)), note: parts.filter(Boolean).join(' ') };
}

function kindNote(place: Described): string {
  const { facts, lookup, candidates, corrections } = place;
  const kinds = namesOf(knownKinds(facts));
  const [best] = candidates;
  const suggestion = suggestionOf(place);
  const perhaps = suggestion
    ? ` Perhaps it is “${suggestion.name}”${suggestion.kinds.length > 0 ? ` (${namesOf(suggestion.kinds)})` : ''}, but that is not certain.`
    : '';
  if (isFrom(place, CORRECTION)) return `The kind is the one you chose.${perhaps}`;
  if (lookup === 'matched' && best) {
    if (corrections.match) return '';
    return `Found as “${best.name}” in the data of ${best.source}.`;
  }
  if (isFrom(place, 'user')) return `The kind is the one you chose.${perhaps}`;
  if (isFrom(place, 'map')) return 'The kind is from the map.';
  if (isFrom(place, 'name')) return `The kind is only from the name.${perhaps}`;
  if (kinds !== '') return '';
  if (corrections.match === null) return 'Kind not known.';
  switch (lookup) {
    case null:
      return 'Kind not looked up yet.';
    case 'suggested':
      return `Kind not known.${perhaps}`;
    case 'outside':
      return 'Kind not known: it seems to be outside Minnesota and Wisconsin.';
    case 'position unknown':
      return corrections.position
        ? `Kind not known.${perhaps}`
        : `Kind not known, because its position is not.${perhaps}`;
    default:
      return 'Kind not known: not found in the place data.';
  }
}
