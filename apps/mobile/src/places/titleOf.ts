import { knownPosition } from '@mkfa/core/saved-places';
import type { StoredPlace } from './store';

/** A held point can be without a name. */
export function titleOf({ title, text, facts }: Pick<StoredPlace, 'title' | 'text' | 'facts'>) {
  if (title !== null) return title;
  // Also when it was moved since.
  const at = facts.some(({ source }) => source === 'user') && knownPosition(facts);
  if (text !== null || !at) return 'Place without a name';
  return `Point at ${at.lat.toFixed(5)}, ${at.lon.toFixed(5)}`;
}
