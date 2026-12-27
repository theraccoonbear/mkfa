/**
 * Whole names, never the start of one: "CITY OF LAKES COMM LAND TRST" is a private trust and
 * "CITY OF PLYMOUTH ET AL" has other owners too. The spellings are those of the three counties.
 */
const PUBLIC_BODIES = [
  /^UNITED STATES OF AMERICA$/,
  /^UNITED STATES POSTAL SERV(ICE)?$/,
  /^STATE OF (MN|MINN|MINNESOTA)( (DNR|DOT|PM|ZOO|DHS|F TAX|TRUST EXEMPT|MILITARY AFFAIRS|(DEPT (OF )?)?ADMIN|DEPT OF TRANSPORT(ATION)?))?$/,
  /^COUNTY OF (HENNEPIN|DAKOTA|RAMSEY)$/,
  /^(HENNEPIN|DAKOTA|RAMSEY) COUNTY( PARKS AND REC)?$/,
  /^(CITY OF )?MPLS (PARK|PK) (BOARD|BD)$/,
  /^MPLS PARK & REC(REATION)? BOARD$/,
  /^THREE RIVERS PARK DISTRICT$/,
  /^METROPOLITAN COUNCIL$/,
  /^(MET|METRO|METROPOLITAN) AIRPORTS COMM(ISSION)?$/,
  /^INDEPENDENT SCHOOL DIST(RICT)?( NO)? \d+$/,
  /^UNIVERSITY OF MINNESOTA$/,
];

/** Case, punctuation and the usual abbreviations aside. */
export const plain = (name: string) =>
  name
    .toUpperCase()
    .replace(/[^A-Z0-9&]+/g, ' ')
    .trim()
    .replace(/\bSAINT\b/g, 'ST')
    .replace(/\bMINNEAPOLIS\b/g, 'MPLS');

/** Whether an owner is surely a public body; a city or town only in its own municipality. */
export function isPublicBody(owner: string, municipality?: string): boolean {
  const name = plain(owner);
  if (PUBLIC_BODIES.some((body) => body.test(name))) return true;
  if (municipality === undefined) return false;
  const place = plain(municipality).replace(/ TOWNSHIP$/, '');
  return [`CITY OF ${place}`, `TOWN OF ${place}`, `${place} TOWNSHIP`].includes(name);
}
