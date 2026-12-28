import { ArcgisLayer, type Feature } from './arcgis.ts';
import { isoDate, present, text, UNKNOWN_OWNER } from './fields.ts';
import type { LandRecord, LandSource, ParcelOptions, Party } from './source.ts';
import { isPublicBody, type Place } from './wisconsin-public-bodies.ts';

const LAYER =
  'https://services3.arcgis.com/n6uYoouQZW75n5WI/arcgis/rest/services/Wisconsin_Statewide_Parcels_DB/FeatureServer/0';
/** No mailing address or tax values: nothing here needs them. */
const FIELDS = [
  'PARCELID',
  'OWNERNME1',
  'OWNERNME2',
  'AUXCLASS',
  'CONAME',
  'PLACENAME',
  'LOADDATE',
];
/** The schema's word for a redacted owner name. */
const REDACTED = /^not available$/i;

/** Parcels and owners in Wisconsin (ADR-1008). */
export function wisconsinParcels(
  fetcher: typeof fetch,
  { outlines }: ParcelOptions = {},
): LandSource {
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
        layer.at(point, FIELDS, signal, outlines),
      ]);
      return { ...info, records: parcels.map(toRecord) };
    },
  };
}

function toRecord({ attributes: parcel, outline }: Feature): LandRecord {
  const county = text(parcel.CONAME);
  const place = { county, municipality: text(parcel.PLACENAME), exempt: isExempt(parcel.AUXCLASS) };
  return {
    kind: 'parcel',
    ...present({
      parcelId: text(parcel.PARCELID),
      county,
      owner: owner([parcel.OWNERNME1, parcel.OWNERNME2], place),
      date: date(parcel.LOADDATE),
      outline,
    }),
  };
}

function owner(lines: readonly unknown[], place: Place): Party | undefined {
  const names = lines
    .map((name) => text(text(name, REDACTED), UNKNOWN_OWNER))
    .filter((name) => name !== undefined);
  const withheld = lines.some((name) => REDACTED.test(text(name) ?? ''));
  // a withheld name can be anyone's, so only a record without one can be called public
  const isPublic = !withheld && names.every((name) => isPublicBody(name, place));
  if (names.length === 0) return withheld ? { withheld: true } : undefined;
  return { names, ...(isPublic && { public: true }), ...(withheld && { withheld: true }) };
}

/**
 * Whether a class says federal (X1), state (X2) or county land (X3, W4). "Other exempt" (X4) can
 * be a church. The V12 schema documentation defines the codes:
 * https://www.sco.wisc.edu/parcels/data/assets/V12/V12_Wisconsin_Statewide_Parcels_Schema_Documentation.pdf
 */
function isExempt(classes: unknown): boolean {
  return (text(classes) ?? '').split(',').some((one) => /^(X[123]|W4)$/.test(one.trim()));
}

/** The day on which the county's data was loaded, given as M/DD/YYYY. */
function date(value: unknown): string | undefined {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text(value) ?? '');
  return match?.[3] ? isoDate(match[3], match[1], match[2]) : undefined;
}
