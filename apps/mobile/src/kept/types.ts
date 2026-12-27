import type { StyleSpecification } from 'maplibre-gl';
import type { Box } from './area';

/** An area whose map is on the phone, or is being loaded. */
export interface KeptMap {
  readonly id: string;
  readonly box: Box;
  readonly keptAt: number;
  readonly style: StyleSpecification;
  /** `broken`: loaded to the end, but tiles are missing. */
  readonly state: 'loading' | 'kept' | 'broken';
  /** What has arrived, from 0 to 1. */
  readonly share: number;
  /** Why nothing arrives at the moment. */
  readonly problem?: 'connection' | 'space' | undefined;
  /** Bytes of its tiles. */
  readonly bytes: number;
  /** Bytes of the letters and icons, which all kept maps share. */
  readonly letters: number;
}

export type Refusal = 'too large' | 'no space' | 'failed';

export interface Kept {
  readonly available: boolean;
  /** Reads what is there and goes on with what was not finished. */
  start(): void;
  /** Newest first. */
  maps(): readonly KeptMap[];
  subscribe(listener: () => void): () => void;
  /** Starts to load the map of a box, unless one is being loaded. */
  keep(box: Box, style: StyleSpecification, bytes: number): Promise<Refusal | undefined>;
  remove(id: string): Promise<void>;
  /** Whether the last download was stopped because it became too large. */
  stopped(): boolean;
}
