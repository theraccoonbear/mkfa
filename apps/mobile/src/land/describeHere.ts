import { formatDistance, formatHeight, heightUnit, unitLength } from '../format';
import type { Units } from '../units';
import type { Here } from './parcelFollower';

/** No number for less than this, however good the fix: the parcel map has errors of its own. */
const MAP_ERROR_M = 10;

/** One line: whose land it is and how far its boundary is. */
export function describeHere(here: Here, accuracy: number, units: Units): string {
  switch (here.status) {
    case 'rough':
      return 'The position is too rough to tell whose land this is.';
    case 'asking':
      return 'Looking up whose land this is…';
    case 'failed':
      return 'The parcel service did not answer. It is asked again further on.';
    case 'offline':
      return 'No connection, so the parcel is not known. It is asked for again further on.';
    case 'none':
      return 'No parcel is known here.';
    case 'parcel': {
      const { names, metres, withheld } = here;
      const owner =
        names[0] ?? (withheld ? 'Owner name not published by the county' : 'Owner not known');
      const who = names.length > 1 ? `${owner} and ${names.length - 1} more` : owner;
      if (metres === undefined) return `${who}, boundary not known`;
      const known = Math.max(accuracy, MAP_ERROR_M);
      if (metres <= known) {
        return `${who}, at or near the boundary: the position is known to ${formatHeight(known, units)}`;
      }
      return `${who}, boundary in ${roundedDown(metres, units)}`;
    }
  }
}

/** In tens of metres or feet, from a thousand on in tenths of a kilometre or mile. */
function roundedDown(metres: number, units: Units): string {
  const small = heightUnit(units);
  if (metres < 1000 * small) {
    return formatHeight(Math.floor(metres / small / 10) * 10 * small, units);
  }
  const large = unitLength(units);
  return formatDistance((Math.floor((metres / large) * 10) / 10) * large, units, 1);
}
