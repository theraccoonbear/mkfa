import { plain } from './minnesota-public-bodies.ts';

/**
 * Whole names, as in minnesota-public-bodies.ts, in spellings that the counties of the statewide
 * compilation held on 2026-12-27 and that list lacks (docs/research/mn-parcel-completeness.md).
 */
const PUBLIC_BODIES = [
  /^USA$/,
  /^(US|U S) FISH & WILDLIFE SERVICE$/,
  /^(MINNESOTA|MINN|MN) STATE OF$/,
  /^STATE OF (MN|MINN|MINNESOTA) (DEPT OF NATURAL RESOURCES|MNDOT)$/,
  /^MINNESOTA DEPT OF NATURAL RESOURCES$/,
  /^IND SCHOOL DIST(RICT)?( NO)? \d+$/,
  /^REGENTS OF (THE )?UNIVERSITY OF MINNESOTA$/,
];

export interface Place {
  /** The county that the parcel lies in, as the source names it. */
  readonly county?: string | undefined;
  /** Its city or township, in any of the forms "Winona", "Winona City" or "City of Winona". */
  readonly municipality?: string | undefined;
}

/**
 * Whether an owner is surely a public body by the spellings of the statewide compilation; the
 * county or city only where the parcel lies in it.
 */
export function isStatewidePublicBody(owner: string, { county, municipality }: Place): boolean {
  const name = plain(owner);
  if (PUBLIC_BODIES.some((body) => body.test(name))) return true;
  const own = [];
  const shire = county === undefined ? '' : plain(county);
  if (shire !== '') own.push(`COUNTY OF ${shire}`, `${shire} COUNTY`);
  const place =
    municipality === undefined
      ? ''
      : plain(municipality)
          .replace(/^(CITY|TOWN) OF /, '')
          .replace(/ CITY$/, '');
  if (place !== '') own.push(`CITY OF ${place}`, `${place} CITY`);
  return own.includes(name);
}
