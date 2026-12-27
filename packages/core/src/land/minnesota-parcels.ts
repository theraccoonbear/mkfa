import type { LatLon } from '../latlon.ts';
import { ArcgisLayer, type Attributes, type Feature } from './arcgis.ts';
import { dayOf, present, text } from './fields.ts';
import { isPublicBody } from './minnesota-public-bodies.ts';
import type { LandRecord, LandSource, ParcelOptions, Party } from './source.ts';

const SERVICE = 'https://arcgis.metc.state.mn.us/data1/rest/services/parcels/Parcels/FeatureServer';
/** No mailing address, tax or value fields: nothing here needs them. */
const FIELDS = ['COUNTY_PIN', 'OWNER_NAME', 'OWNER_MORE', 'CO_NAME', 'CTU_NAME', 'EXP_DATE'];

/**
 * The extent of each layer's parcels as the service gave it, on 2026-12-24 for Dakota, Hennepin
 * and Ramsey and on 2026-12-27 for the others. Every parcel lies in its layer's extent, and the
 * extents overlap along the county lines.
 */
const COUNTIES = [
  { layer: 0, south: 45.0355, north: 45.4146, west: -93.5127, east: -93.0185 }, // Anoka
  { layer: 1, south: 44.6355, north: 44.9785, west: -94.0126, east: -93.5202 }, // Carver
  { layer: 2, south: 44.4691, north: 44.9233, west: -93.3297, east: -92.7319 }, // Dakota
  { layer: 3, south: 44.7855, north: 45.2457, west: -93.768, east: -93.1774 }, // Hennepin
  { layer: 4, south: 44.8877, north: 45.1246, west: -93.2279, east: -92.9841 }, // Ramsey
  { layer: 5, south: 44.5431, north: 44.8127, west: -93.91, east: -93.278 }, // Scott
  { layer: 6, south: 44.7473, north: 45.2969, west: -93.0205, east: -92.7408 }, // Washington
] as const;
/** About a kilometre, in case a later release reaches a little further. */
const MARGIN = 0.01;

/** The service itself gives none. The disclaimers are those of the counties (ADR-1019). */
const ATTRIBUTION =
  'Metro Regional Parcel Dataset, MetroGIS and the Metropolitan Council, with data from Anoka, ' +
  'Carver, Dakota, Hennepin, Ramsey, Scott and Washington Counties: ' +
  'https://gis.data.mn.gov/maps/136b28bd0d874076b702ca55b9aafffc/about. ' +
  'Provided as is, without warranty; not suitable for legal, engineering or surveying purposes. ' +
  'Dakota County disclaimer: https://dakotacountymn.gov/residents/home-property/gis-data';

/** Parcels and owners in the seven Minnesota metro counties (ADR-1019). */
export function minnesotaParcels(
  fetcher: typeof fetch,
  { outlines }: ParcelOptions = {},
): LandSource {
  const counties = COUNTIES.map((area) => ({
    area,
    layer: new ArcgisLayer(`${SERVICE}/${area.layer}`, fetcher),
  }));
  const near = (point: LatLon) => counties.filter(({ area }) => holds(area, point));
  return {
    id: 'mn-metro-parcels',
    name: 'Parcels of the seven Twin Cities metro counties, Minnesota',
    // short, so that a name that the publisher removes is soon gone here too
    cacheMs: 60 * 60 * 1000,
    covers: (point) => near(point).length > 0,
    async lookup(point, signal) {
      // One failure fails all: without it, a neighbour's empty answer would pass for "unknown".
      const answers = await Promise.all(
        near(point).map(async ({ layer }) => {
          const [date, parcels] = await Promise.all([
            layer.latest('EXP_DATE', signal),
            layer.at(point, FIELDS, signal, outlines),
          ]);
          return { date, parcels };
        }),
      );
      const [oldest = ''] = answers.map(({ date }) => date).sort();
      return {
        date: oldest,
        attribution: ATTRIBUTION,
        records: answers.flatMap(({ parcels }) => parcels.map(toRecord)),
      };
    },
  };
}

function holds(area: (typeof COUNTIES)[number], { lat, lon }: LatLon): boolean {
  return (
    lat >= area.south - MARGIN &&
    lat <= area.north + MARGIN &&
    lon >= area.west - MARGIN &&
    lon <= area.east + MARGIN
  );
}

function toRecord({ attributes: parcel, outline }: Feature): LandRecord {
  return {
    kind: 'parcel',
    ...present({
      parcelId: text(parcel.COUNTY_PIN),
      county: text(parcel.CO_NAME),
      owner: owner(parcel),
      date: dayOf(parcel.EXP_DATE),
      outline,
    }),
  };
}

function owner(parcel: Attributes): Party | undefined {
  const more = ownerText(parcel.OWNER_MORE);
  // the second line is mostly another owner, but sometimes a street address
  const names = [ownerText(parcel.OWNER_NAME), more && /^\d/.test(more) ? undefined : more].filter(
    (name) => name !== undefined,
  );
  if (names.length === 0) return undefined;
  const municipality = text(parcel.CTU_NAME);
  return {
    names,
    ...(names.every((name) => isPublicBody(name, municipality)) && { public: true }),
  };
}

/** The name without the mailing details that a few records carry behind it. */
function ownerText(value: unknown): string | undefined {
  return text(text(value)?.replace(/(^|\s)(c\/o|attn|p\.? ?o\.? box)\b.*$/i, ''));
}
