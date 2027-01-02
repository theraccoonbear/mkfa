import { isValidLatLon, type LatLon } from '../latlon.ts';
import { s2CellCentre } from './s2.ts';

/**
 * A position near a place, from the id in its address. Google does not document
 * that the id says this, so it can be wrong by kilometres or altogether. It only
 * narrows a search, and is no LatLon so that it cannot be shown or stored as one.
 */
export interface PositionHint {
  readonly nearLat: number;
  readonly nearLon: number;
}

/** What the address of a place says. Nothing is asked of Google for it. */
export interface PlaceAddress {
  /** As in the address, where it has one. */
  readonly name?: string;
  /** The first id, in lower-case hexadecimal digits without leading zeros. */
  readonly cellId?: string;
  /** The second id, written the same way. Google calls it cid, in decimal digits. */
  readonly cid?: string;
  /** Only where the address is that of a position, such as a dropped pin. */
  readonly position?: LatLon;
  readonly hint?: PositionHint;
}

/**
 * `place`: a place on Google Maps. `other`: a web page, an image, a product, or
 * something else on Google Maps, such as directions. `unknown`: cannot be told,
 * as for a short link, or a search on Google Maps.
 */
export type SavedAddress =
  ({ readonly kind: 'place' } & PlaceAddress) | { readonly kind: 'other' | 'unknown' };

/** Longest address that is looked into, in UTF-16 code units. */
const MAX_ADDRESS = 10_000;

const ADDRESS = /^https?:\/\/([^/?#\s]+)([^?#\s]*)(?:\?([^#\s]*))?(?:#\S*)?$/i;
const GOOGLE = /^(?:(www|maps)\.)?google\.(?:com|[a-z]{2}|com?\.[a-z]{2})$/;
/** Directions, maps people made themselves, and contributions, by the first part of the path. */
const OTHER_PAGES = new Set(['dir', 'd', 'contrib']);
const IDS = /!1s0x([0-9a-f]{1,16}):0x([0-9a-f]{1,16})(?![0-9a-f])/i;
const ID_PAIR = /^0x([0-9a-f]{1,16}):0x([0-9a-f]{1,16})$/i;
const POSITION = /^\s*([+-]?\d{1,2}(?:\.\d+)?)\s*,\s*([+-]?\d{1,3}(?:\.\d+)?)\s*$/;

/** Whether a field holds the address of something on the web. */
export function isWebAddress(text: string): boolean {
  return /^\s*https?:\/\/[^\s/]/i.test(text);
}

/** Whether an address is one of Google Maps, of a place or of anything else, or a short link to it. */
export function isGoogleMaps(address: string): boolean {
  const parts = address.length > MAX_ADDRESS ? null : ADDRESS.exec(address.trim());
  return parts !== null && isMapsPage(hostOf(parts), parts[2] as string);
}

const hostOf = (parts: RegExpExecArray) => (parts[1] as string).toLowerCase().replace(/:\d+$/, '');

const isShort = (host: string, path: string) =>
  host === 'maps.app.goo.gl' || (host === 'goo.gl' && /^\/maps\//.test(path));

function isMapsPage(host: string, path: string): boolean {
  const google = GOOGLE.exec(host);
  return (
    isShort(host, path) ||
    (google !== null && (google[1] === 'maps' || /^\/maps(?:\/|$)/.test(path)))
  );
}

/** Says what an address leads to, and for a place, what it tells about it. */
export function readSavedAddress(address: string): SavedAddress {
  const unknown = { kind: 'unknown' } as const;
  if (address.length > MAX_ADDRESS) return unknown;
  const parts = ADDRESS.exec(address.trim());
  if (!parts) return unknown;
  const host = hostOf(parts);
  const path = parts[2] as string;
  if (isShort(host, path)) return unknown;
  if (!isMapsPage(host, path)) return { kind: 'other' };

  const [what = '', subject = ''] = path
    .replace(/^\/maps(?=\/|$)/, '')
    .split('/')
    .slice(1);
  const query = readQuery(parts[3] ?? '');
  if (what === 'place') {
    const text = decode(subject.startsWith('data=') || subject.startsWith('@') ? '' : subject);
    const ids = IDS.exec(path);
    return place(text, ids?.[1], ids?.[2]);
  }
  if (what === 'search') {
    const found = place(query.get('query') ?? decode(subject));
    return found.position ? found : unknown;
  }
  if (what !== '') return OTHER_PAGES.has(what) ? { kind: 'other' } : unknown;
  const pair = ID_PAIR.exec(query.get('ftid') ?? '');
  const cid = pair?.[2] ?? fromDecimal(query.get('cid') ?? '');
  const found = place(query.get('q') ?? '', pair?.[1], cid);
  return (found.cellId ?? found.cid ?? found.position) ? found : unknown;
}

function place(
  text: string,
  cell?: string,
  second?: string,
): { readonly kind: 'place' } & PlaceAddress {
  const position = readPosition(text);
  const name = position ? '' : text.trim();
  const cellId = withoutZeros(cell);
  const cid = withoutZeros(second);
  const hint = hintOf(cellId);
  return {
    kind: 'place',
    ...(name && { name }),
    ...(cellId && { cellId }),
    ...(cid && { cid }),
    ...(position && { position }),
    ...(hint && { hint }),
  };
}

/** The hint in the first id of an address. */
export function hintOf(cellId: string): PositionHint | undefined {
  const centre = s2CellCentre(cellId);
  return centre && { nearLat: centre.lat, nearLon: centre.lon };
}

function readPosition(text: string): LatLon | undefined {
  const numbers = POSITION.exec(text);
  if (!numbers) return undefined;
  const position = { lat: Number(numbers[1]), lon: Number(numbers[2]) };
  return isValidLatLon(position) ? position : undefined;
}

/** An id of zero stands for none. */
function withoutZeros(digits = ''): string {
  return digits.toLowerCase().replace(/^0+/, '');
}

function fromDecimal(digits: string): string | undefined {
  if (!/^\d{1,20}$/.test(digits)) return undefined;
  const hexadecimal = BigInt(digits).toString(16);
  return hexadecimal.length <= 16 ? hexadecimal : undefined;
}

/** The first value of each name. */
function readQuery(query: string): ReadonlyMap<string, string> {
  const values = new Map<string, string>();
  for (const pair of query.split('&')) {
    const equals = pair.indexOf('=');
    if (equals < 0) continue;
    const name = decode(pair.slice(0, equals));
    if (!values.has(name)) values.set(name, decode(pair.slice(equals + 1)));
  }
  return values;
}

/** Text with a broken escape stays as it is. */
function decode(text: string): string {
  const spaced = text.replaceAll('+', ' ');
  try {
    return decodeURIComponent(spaced);
  } catch {
    return spaced;
  }
}
