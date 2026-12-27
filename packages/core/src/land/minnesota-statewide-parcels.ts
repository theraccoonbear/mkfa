import type { LatLon } from '../latlon.ts';
import { SafeError } from '../safe-error.ts';
import { ArcgisLayer, type Attributes, type Feature } from './arcgis.ts';
import { dayOf, present, text } from './fields.ts';
import { isPublicBody } from './minnesota-public-bodies.ts';
import { isStatewidePublicBody } from './minnesota-statewide-public-bodies.ts';
import type { LandRecord, LandSource, ParcelOptions, Party } from './source.ts';

const SERVICE =
  'https://enterprise.gisdata.mn.gov/aghost/rest/services/us_mn_state_mngeo/plan_parcels_open/FeatureServer';
/** Field names are lower case in this service. No mailing address, tax or value fields. */
const FIELDS = [
  'county_pin',
  'owner_name',
  'owner_more',
  'co_code',
  'co_name',
  'ctu_name',
  'postcomm',
  'exp_date',
];

/**
 * The counties outside the seven metro counties whose `owner_name` was filled on at least 90% of
 * parcels on 2026-12-27, with the extent of their parcels in WGS 84 on that day
 * (docs/research/mn-parcel-completeness.md). The metro counties belong to `mn-metro-parcels`
 * (ADR-1019), so that no point gets two answers, whichever of them that source serves.
 */
const COUNTIES = [
  { code: '27001', south: 46.154, north: 47.0302, west: -93.8122, east: -93.0537 }, // Aitkin
  { code: '27005', south: 46.7155, north: 47.1526, west: -96.1947, east: -95.1622 }, // Becker
  { code: '27017', south: 46.4172, north: 46.7691, west: -93.0647, east: -92.2917 }, // Carlton
  { code: '27021', south: 46.2765, north: 47.4808, west: -94.7871, east: -93.774 }, // Cass
  { code: '27023', south: 44.751, north: 45.1527, west: -96.037, east: -95.2465 }, // Chippewa
  { code: '27025', south: 45.2962, north: 45.7309, west: -93.1421, east: -92.6476 }, // Chisago
  { code: '27031', south: 47.4652, north: 48.2459, west: -91.032, east: -89.4917 }, // Cook
  { code: '27035', south: 46.156, north: 46.8054, west: -94.3952, east: -93.776 }, // Crow Wing
  { code: '27039', south: 43.8484, north: 44.1969, west: -93.046, east: -92.6782 }, // Dodge
  { code: '27041', south: 45.7586, north: 46.1082, west: -95.7701, east: -95.1386 }, // Douglas
  { code: '27059', south: 45.4117, north: 45.7342, west: -93.5135, east: -93.0196 }, // Isanti
  { code: '27063', south: 43.5, north: 43.8481, west: -95.4547, east: -94.8544 }, // Jackson
  { code: '27071', south: 47.8458, north: 48.711, west: -94.4304, east: -93.0807 }, // Koochiching
  { code: '27073', south: 44.8047, north: 45.275, west: -96.4529, east: -95.7366 }, // Lac qui Parle
  { code: '27075', south: 46.94, north: 48.2043, west: -91.8001, east: -91.0208 }, // Lake
  { code: '27083', south: 44.1951, north: 44.6308, west: -96.0935, east: -95.5933 }, // Lyon
  { code: '27097', south: 45.7739, north: 46.3482, west: -94.6534, east: -93.7635 }, // Morrison
  { code: '27099', south: 43.4997, north: 43.8488, west: -93.0496, east: -92.449 }, // Mower
  { code: '27101', south: 43.8479, north: 44.1965, west: -96.0646, east: -95.4621 }, // Murray
  { code: '27109', south: 43.8339, north: 44.1956, west: -92.6893, east: -92.0789 }, // Olmsted
  { code: '27111', south: 46.1068, north: 46.7181, west: -96.2812, east: -95.1457 }, // Otter Tail
  { code: '27113', south: 47.9338, north: 48.175, west: -96.5012, east: -95.5823 }, // Pennington
  { code: '27117', south: 43.8486, north: 44.1975, west: -96.4534, east: -96.0637 }, // Pipestone
  { code: '27119', south: 47.4985, north: 48.174, west: -97.1472, east: -95.5536 }, // Polk
  { code: '27141', south: 45.2468, north: 45.5602, west: -94.1536, east: -93.5098 }, // Sherburne
  { code: '27147', south: 43.8481, north: 44.1967, west: -93.4068, east: -93.0454 }, // Steele
  { code: '27149', south: 45.412, north: 45.76, west: -96.2541, east: -95.7474 }, // Stevens
  { code: '27137', south: 46.6501, north: 48.6282, west: -93.098, east: -91.7889 }, // St. Louis
  { code: '27157', south: 44.1067, north: 44.4554, west: -92.551, east: -91.8584 }, // Wabasha
  { code: '27169', south: 43.8463, north: 44.1931, west: -92.0795, east: -91.2852 }, // Winona
  { code: '27171', south: 44.9777, north: 45.4237, west: -94.2615, east: -93.5152 }, // Wright
] as const;
const ENABLED = new Set<string>(COUNTIES.map(({ code }) => code));
/** About a kilometre, in case a later release reaches a little further. */
const MARGIN = 0.01;

/** The service itself gives none (ADR-1133). */
const ATTRIBUTION =
  'Parcels, Compiled from Opt-In Open Data Counties, Minnesota, by the Minnesota Geospatial ' +
  'Information Office (MnGeo) from county data: ' +
  'https://gis.data.mn.gov/maps/69148d3959194a05a23964cc60f6517b. Provided as is, without ' +
  'guarantee of accuracy, currency or fitness; not suitable for accurate boundary determination. ' +
  'MnGeo disclaimer: https://www.mngeo.state.mn.us/chouse/disclaimer.html';

/** Whole values with which some counties say that nobody knows the owner (#154); not a name. */
const UNKNOWN =
  /^((owner )?unknown( owner)?|unknown, no patent of record|unknown heirs \| see notes)$/i;

/** Parcels and owners in the Minnesota counties of MnGeo's compilation that fill them (ADR-1133). */
export function minnesotaStatewideParcels(
  fetcher: typeof fetch,
  { outlines }: ParcelOptions = {},
): LandSource {
  const parcels = new ArcgisLayer(`${SERVICE}/0`, fetcher);
  // one row per county, with the day on which MnGeo acquired the county's data
  const counties = new ArcgisLayer(`${SERVICE}/1`, fetcher);
  const acquired = async (signal: AbortSignal) => {
    const rows = await counties.rows(['countyfips', 'acqdate'], signal);
    return new Map(rows.map((row) => [`27${text(row.countyfips)}`, dayOf(row.acqdate)]));
  };
  const near = (point: LatLon) => COUNTIES.filter((county) => holds(county, point));
  return {
    id: 'mn-statewide-parcels',
    name: 'Parcels of Minnesota counties outside the metro, compiled by MnGeo',
    // short, so that a name that the publisher removes is soon gone here too
    cacheMs: 60 * 60 * 1000,
    covers: (point) => near(point).length > 0,
    async lookup(point, signal) {
      const [days, found] = await Promise.all([
        acquired(signal),
        parcels.at(point, FIELDS, signal, outlines),
      ]);
      // A box cannot tell counties apart: the county of each parcel decides.
      const kept = found.filter(({ attributes }) => ENABLED.has(String(attributes.co_code)));
      const codes = new Set([
        ...near(point).map(({ code }) => code),
        ...kept.map(({ attributes }) => String(attributes.co_code)),
      ]);
      const dates = [...codes].map((code) => days.get(code));
      if (dates.some((date) => date === undefined)) throw new SafeError('source gives no date');
      const [oldest = ''] = (dates as string[]).sort();
      return {
        date: oldest,
        attribution: ATTRIBUTION,
        records: kept.map((feature) => toRecord(feature, days)),
      };
    },
  };
}

function holds(county: (typeof COUNTIES)[number], { lat, lon }: LatLon): boolean {
  return (
    lat >= county.south - MARGIN &&
    lat <= county.north + MARGIN &&
    lon >= county.west - MARGIN &&
    lon <= county.east + MARGIN
  );
}

function toRecord(
  { attributes: parcel, outline }: Feature,
  acquired: ReadonlyMap<string, string | undefined>,
): LandRecord {
  return {
    kind: 'parcel',
    ...present({
      parcelId: text(parcel.county_pin),
      county: text(parcel.co_name),
      owner: owner(parcel),
      // the export date is filled in only a few counties
      date: dayOf(parcel.exp_date) ?? acquired.get(String(parcel.co_code)),
      outline,
    }),
  };
}

function owner(parcel: Attributes): Party | undefined {
  // Wabasha joins its owner lines with " | "; later lines and the second field are mostly another
  // owner, but sometimes a street address. A value that names nobody can contain the separator.
  const [first, ...more] = text(parcel.owner_name, UNKNOWN)?.split(' | ') ?? [];
  const names = [
    ownerText(first),
    ...[...more, parcel.owner_more].map((line) => {
      const name = ownerText(line);
      return name && /^\d/.test(name) ? undefined : name;
    }),
  ].filter((name) => name !== undefined);
  if (names.length === 0) return undefined;
  const county = text(parcel.co_name);
  // where the county leaves the city or township empty, the postal community stands in
  const municipality = text(parcel.ctu_name) ?? text(parcel.postcomm);
  const isPublic = (name: string) =>
    isPublicBody(name, municipality) || isStatewidePublicBody(name, { county, municipality });
  return { names, ...(names.every(isPublic) && { public: true }) };
}

/** The name without the mailing details behind it; "%" stands for "care of" in some counties. */
function ownerText(value: unknown): string | undefined {
  return text(text(value)?.replace(/(^|\s)(%|(c\/o|attn|p\.? ?o\.? box)\b).*$/i, ''), UNKNOWN);
}
