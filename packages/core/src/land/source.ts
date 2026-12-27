import type { LatLon } from '../latlon.ts';
import type { Outline } from './outline.ts';

/** One party as a source names it, spelled as the source spells it. */
export interface Party {
  readonly type?: string;
  readonly names?: readonly string[];
  /** Set when an explicit rule says that this is a public body. Absent means not known, never private. */
  readonly public?: true;
  /**
   * Set when the source says that it holds a name back, as Wisconsin's "NOT AVAILABLE" does.
   * `names` then has only the names that it does give, if any. Absent means not known: a blank
   * name is missing, not withheld.
   */
  readonly withheld?: true;
}

/** One area that covers the point. A field that the source leaves empty or redacts is absent (see `Party.withheld`). */
export interface LandRecord {
  /** A protected area is not proof of public land: see `category` and `owner`. */
  readonly kind: 'protected-area' | 'parcel';
  readonly name?: string;
  /** How the area is protected: owned outright, easement, designation and so on. */
  readonly category?: string;
  readonly designation?: string;
  readonly publicAccess?: string;
  readonly owner?: Party;
  readonly manager?: Party;
  readonly parcelId?: string;
  readonly county?: string;
  /** Date of this record in the source: YYYY, YYYY-MM or YYYY-MM-DD. */
  readonly date?: string;
  /** Where the area ends, approximately. Absent unless asked for (`ParcelOptions`). */
  readonly outline?: Outline;
}

export interface ParcelOptions {
  /** Ask for the outlines too. One that cannot be had does not cost the rest of the record. */
  readonly outlines?: boolean;
}

export interface SourceAnswer {
  /** Day on which the source last changed its data, YYYY-MM-DD. */
  readonly date: string;
  readonly attribution: string;
  /** Every record that covers the point; none means unknown. */
  readonly records: readonly LandRecord[];
}

/** An outside GIS service (ADR-0002). How many requests or layers it takes is its own business. */
export interface LandSource {
  readonly id: string;
  readonly name: string;
  /** How long an answer may be reused; ADR-1008 gives the reason for each source. */
  readonly cacheMs: number;
  /** False only where the source cannot have data; it is then not asked. */
  covers(point: LatLon): boolean;
  /** Throws when the source fails; an answer without records means that it knows nothing here. */
  lookup(point: LatLon, signal: AbortSignal): Promise<SourceAnswer>;
}
