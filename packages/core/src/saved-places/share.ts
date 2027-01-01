import { isGoogleMaps, type PlaceAddress, readSavedAddress } from './address.ts';

/** What the text that Google Maps shares says about a place: for a short link the name at most. */
export type SharedPlace = Pick<PlaceAddress, 'name' | 'cellId' | 'cid' | 'position'>;

/** Longest text that is looked into, in UTF-16 code units. */
const MAX_TEXT = 20_000;
const MAX_NAME = 300;

const LINK = /https?:\/\/[^\s<>"]*/gi;
/** Around a name that stands on one line with its link. */
const AROUND = /^[\s:,|\u{2013}\u{2014}-]+|[\s:,|\u{2013}\u{2014}-]+$/gu;
/** A phone number, or a position, and no name. */
const NUMBERS = /^[\d\s()+.,/\u{b0}'"NSEW-]*$/u;

/**
 * Reads the text of a place that was shared from Google Maps. Google does not document its form, so
 * the name is a guess where the link does not have it: the first line with words. Never throws.
 */
export function readSharedPlace(text: string): SharedPlace {
  const start = text.slice(0, MAX_TEXT);
  const links = start.match(LINK) ?? [];
  const addresses = links.filter(isGoogleMaps).map(readSavedAddress);
  const found = addresses.find((address) => address.kind === 'place');
  const { name = nameIn(start), cellId, cid, position }: PlaceAddress = found ?? {};
  return {
    ...(name && { name }),
    ...(cellId && { cellId }),
    ...(cid && { cid }),
    ...(position && { position }),
  };
}

function nameIn(text: string): string | undefined {
  return text
    .split(/[\r\n\u{2028}\u{2029}]+/u)
    .map((line) => line.replace(LINK, ' ').replace(AROUND, ''))
    .find((line) => /[\p{L}\p{N}]/u.test(line) && !NUMBERS.test(line))
    ?.slice(0, MAX_NAME);
}
