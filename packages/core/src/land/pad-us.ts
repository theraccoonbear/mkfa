import { ArcgisLayer, type Attributes } from './arcgis.ts';
import { isoDate, present, text } from './fields.ts';
import type { LandRecord, LandSource, Party } from './source.ts';

const LAYER =
  'https://services.arcgis.com/v01gqwM5QqNysAAi/ArcGIS/rest/services/Manager_Name_PADUS/FeatureServer/0';
const FIELDS = [
  'Category',
  'Own_Type',
  'Own_Name',
  'Mang_Type',
  'Mang_Name',
  'Des_Tp',
  'Unit_Nm',
  'Pub_Access',
  'Src_Date',
];
/** "Designation" stands in the owner fields when PAD-US does not know the owner. */
const NO_VALUE = /^(unknown|designation)$/i;

/** Public and protected land of the United States, from the USGS. */
export function padUs(fetcher: typeof fetch): LandSource {
  const layer = new ArcgisLayer(LAYER, fetcher);
  return {
    id: 'pad-us',
    name: 'Protected Areas Database of the United States (PAD-US)',
    cacheMs: 24 * 60 * 60 * 1000,
    // The states and territories on both sides of the date line, Palau to the Virgin Islands.
    covers: ({ lat, lon }) => lat >= -16 && lat <= 75 && (lon <= -64 || lon >= 130),
    async lookup(point, signal) {
      const [info, areas] = await Promise.all([
        layer.info(signal),
        layer.at(point, FIELDS, signal),
      ]);
      return { ...info, records: areas.map(({ attributes }) => toRecord(attributes)) };
    },
  };
}

function toRecord(area: Attributes): LandRecord {
  return {
    kind: 'protected-area',
    ...present({
      name: text(area.Unit_Nm),
      category: text(area.Category, /^unknown$/i),
      designation: text(area.Des_Tp, /^unknown$/i),
      publicAccess: text(area.Pub_Access, /^unknown( access)?$/i),
      owner: party(area.Own_Type, area.Own_Name),
      manager: party(area.Mang_Type, area.Mang_Name),
      date: date(area.Src_Date),
    }),
  };
}

function party(type: unknown, name: unknown): Party | undefined {
  const known = text(name, NO_VALUE);
  return present({ type: text(type, NO_VALUE), names: known === undefined ? undefined : [known] });
}

function date(value: unknown): string | undefined {
  const match = /^(\d{4})(?:\/(\d{1,2})(?:\/(\d{1,2}))?)?$/.exec(text(value) ?? '');
  return match?.[1] ? isoDate(match[1], match[2], match[3]) : undefined;
}
