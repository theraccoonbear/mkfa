/** Whole names, which need no other sign. */
const PUBLIC_BODIES = [
  /^UNITED STATES OF AMERICA$/,
  /^(UNITED STATES|US|U S) POSTAL SERVICE$/,
  /^STATE OF WISCONSIN$/,
  /^WISCONSIN STATE OF$/,
  /^(BOARD OF )?REGENTS?( OF)?( THE)? (UW|U OF WIS|UNIV(ERSITY)? OF (WI|WIS|WISC|WISCONSIN))( SYSTEMS?)?$/,
  /^UNIV(ERSITY)? OF WIS(CONSIN)?$/,
  /^(DANE|COLUMBIA|SAUK) COUNTY (PARKS|REGIONAL AIRPORT)$/,
];

/** Beginnings, which count only on land in a federal, state or county class. */
const EXEMPT_BODIES = [
  /^(UNITED STATES OF AMERICA|USA|U S A|U S GOV T|U S GOVT|US FEDERAL|VETERANS ADMINISTRATION)\b/,
  /^STATE OF WISCONSIN\b/,
  /^(WI|WIS|WISCONSIN) (DNR|DOT|DEPT|DEPARTMENT|HWY COMM|HIGHWAY COMM|CONSERV COMM)/,
  /^(BOARD OF )?REGENTS?( OF)?( THE)? (UNIV|UNIVERSITY|U|UW)\b/,
  /^(DANE|COLUMBIA|SAUK) COUNTY (HIGHWAY|HWY|PARKS?|WASTE|SOLID WASTE)\b/,
];
/** Land held in trust for a tribe is not public, and a foundation is not the university. */
const NOT_PUBLIC =
  /\b(TRUST|TRIBE|NATION|LLC|INC|LTD|CORP|CO|FOUNDATION|ASSN|ASSOCIATION|SOCIETY|ET AL|LESSEE)\b/;

/** Case and punctuation aside. */
const plain = (name: string) =>
  name
    .toUpperCase()
    .replace(/[^A-Z0-9&]+/g, ' ')
    .trim();

export interface Place {
  readonly county?: string | undefined;
  /** With its kind, as in "CITY OF MADISON". */
  readonly municipality?: string | undefined;
  /** In a federal, state or county class. Alone it proves nothing: companies have it too. */
  readonly exempt: boolean;
}

/** Whether an owner is surely a public body; a county or municipality only on its own ground. */
export function isPublicBody(owner: string, { county, municipality, exempt }: Place): boolean {
  const name = plain(owner);
  if (PUBLIC_BODIES.some((body) => body.test(name))) return true;
  if (county !== undefined) {
    const own = plain(county);
    if ([`${own} COUNTY`, `COUNTY OF ${own}`, `${own} COUNTY OF`].includes(name)) return true;
  }
  const [, kind, of] = /^(CITY|VILLAGE|TOWN) OF (.+)$/.exec(plain(municipality ?? '')) ?? [];
  if (kind && [`${kind} OF ${of}`, `${of} ${kind} OF`].includes(name)) return true;
  return exempt && EXEMPT_BODIES.some((body) => body.test(name)) && !NOT_PUBLIC.test(name);
}
