import { ArcgisLayer, type Attributes } from './arcgis.ts';
import { isoDate, present, text } from './fields.ts';
import type { LandRecord, LandSource } from './source.ts';

const LAYER =
  'https://services3.arcgis.com/n6uYoouQZW75n5WI/arcgis/rest/services/Wisconsin_Statewide_Parcels_DB/FeatureServer/0';
/** No mailing address or tax values: nothing here needs them. */
const FIELDS = ['PARCELID', 'OWNERNME1', 'OWNERNME2', 'CONAME', 'LOADDATE'];
/** The schema's word for a redacted owner name. */
const REDACTED = /^not available$/i;

/** Parcels and owners in Wisconsin. Off by default: ADR-1008 says what enabling it requires. */
export function wisconsinParcels(fetcher: typeof fetch): LandSource {
  const layer = new ArcgisLayer(LAYER, fetcher);
  return {
    id: 'wi-parcels',
    name: 'Wisconsin Statewide Parcels',
    // short, so that a name that the state removes is soon gone here too
    cacheMs: 60 * 60 * 1000,
    // the extent that the layer publishes
    covers: ({ lat, lon }) => lat >= 42.49 && lat <= 47.09 && lon >= -92.89 && lon <= -86.76,
    async lookup(point, signal) {
      const [info, parcels] = await Promise.all([
        layer.info(signal),
        layer.at(point, FIELDS, signal),
      ]);
      return { ...info, records: parcels.map(toRecord) };
    },
  };
}

function toRecord(parcel: Attributes): LandRecord {
  const names = [parcel.OWNERNME1, parcel.OWNERNME2]
    .map((name) => text(name, REDACTED))
    .filter((name) => name !== undefined);
  return {
    kind: 'parcel',
    ...present({
      parcelId: text(parcel.PARCELID),
      county: text(parcel.CONAME),
      owner: names.length > 0 ? { names } : undefined,
      date: date(parcel.LOADDATE),
    }),
  };
}

/** The day on which the county's data was loaded, given as M/DD/YYYY. */
function date(value: unknown): string | undefined {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text(value) ?? '');
  return match?.[3] ? isoDate(match[3], match[1], match[2]) : undefined;
}
