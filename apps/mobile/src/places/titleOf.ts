import type { StoredPlace } from './store';

/** A held point can be without a name. */
export function titleOf({ title, text, facts }: Pick<StoredPlace, 'title' | 'text' | 'facts'>) {
  if (title !== null) return title;
  const at = facts.find(({ source, lat }) => source === 'user' && lat !== null);
  if (text !== null || at?.lat == null || at.lon === null) return 'Place without a name';
  return `Point at ${at.lat.toFixed(5)}, ${at.lon.toFixed(5)}`;
}
