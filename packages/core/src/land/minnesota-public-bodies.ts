/**
 * Whole names, never the start of one: "CITY OF LAKES COMM LAND TRST" is a private trust and
 * "CITY OF PLYMOUTH ET AL" has other owners too. The spellings are those found in the seven layers
 * (ADR-1019); Anoka puts the kind of body last, as in "ANOKA COUNTY OF".
 */
const PUBLIC_BODIES = [
  /^UNITED STATES OF AMERICA$/,
  /^(UNITED STATES|US) POSTAL SERV(ICE)?$/,
  /^STATE OF (MN|MINN|MINNESOTA)( (DNR|DOT|PM|ZOO|DHS|F TAX|TRUST EXEMPT|MILITARY AFFAIRS|(DEPT (OF )?)?ADMIN|DEPT OF TRANSPORT(ATION)?))?$/,
  /^(MN|MINNESOTA) STATE OF( (DNR|DOT))?$/,
  /^DNR MINNESOTA DEPT OF NATURAL RESOURCES$/,
  /^(THE )?COUNTY OF (ANOKA|CARVER|DAKOTA|HENNEPIN|RAMSEY|SCOTT|WASHINGTON)$/,
  /^(ANOKA|CARVER|DAKOTA|HENNEPIN|RAMSEY|SCOTT|WASHINGTON) COUNTY( OF)?( PARKS( AND REC| DEPT| DEPARTMENT)?)?$/,
  /^(CITY OF )?MPLS (PARK|PK) (BOARD|BD)$/,
  /^MPLS PARK & REC(REATION)? BOARD$/,
  /^THREE RIVERS PARK DISTRICT$/,
  /^METROPOLITAN COUNCIL$/,
  /^(MET|METRO|METROPOLITAN) AIRPORTS COMM(ISSION)?$/,
  /^(INDEPENDENT|IND) SCHOOL DIST(RICT)?( NO)? \d+$/,
  /^ISD \d+$/,
  /^(UNIVERSITY OF MINNESOTA|MINNESOTA UNIVERSITY OF)$/,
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
  return [
    `CITY OF ${place}`,
    `TOWN OF ${place}`,
    `TOWNSHIP OF ${place}`,
    `${place} TOWNSHIP`,
    `${place} CITY OF`,
    `${place} TOWNSHIP OF`,
  ].includes(name);
}
