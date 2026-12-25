import type { Point } from './point.ts';

// How a finished recording travels between the app and the backend (ADR-1043).
// Whatever is sent is checked with the functions here on both sides.

/**
 * What began a segment: the user twice, or the system after it had ended the
 * recorder. IMPORT: it comes from a file, like all others of its recording, and
 * its fixes are connected however far apart they are (ADR-1042).
 */
export const SEGMENT_CAUSES = ['START', 'RESUME', 'RESTART', 'IMPORT'] as const;
/** Every piece but the last has this many fixes. */
export const PIECE_FIXES = 1000;
export const MAX_SEGMENTS = 5000;
/** 11 days at one fix a second. */
export const MAX_FIXES = 1_000_000;

export interface SyncedSegment {
  readonly cause: (typeof SEGMENT_CAUSES)[number];
  readonly startedAt: number;
  /** Null when it was cut off. */
  readonly endedAt: number | null;
  /** How many of the recording's fixes, in their order, belong to it. */
  readonly fixes: number;
}

/** A finished recording without its fixes. Times are Unix times in milliseconds. */
export interface SyncedRecording {
  readonly startedAt: number;
  readonly endedAt: number;
  readonly segments: readonly SyncedSegment[];
}

/** A fix with everything the recorder stores (ADR-1005). */
export interface RecordedFix extends Point {
  readonly altitudeAccuracy?: number;
  readonly speed?: number;
  readonly speedAccuracy?: number;
}

/** Consecutive fixes, one list per field; null where the receiver gave nothing. */
export interface FixPiece {
  readonly time: readonly number[];
  readonly lat: readonly number[];
  readonly lon: readonly number[];
  readonly accuracy: readonly (number | null)[];
  readonly altitude: readonly (number | null)[];
  readonly altitudeAccuracy: readonly (number | null)[];
  readonly speed: readonly (number | null)[];
  readonly speedAccuracy: readonly (number | null)[];
}

const LATEST = Date.UTC(10_000, 0) - 1;
/** Far beyond anything real, but some receivers report 4294967 m for "unknown". */
export const LARGEST_AMOUNT = 1e9;

const within = (min: number, max: number) => (value: unknown) =>
  typeof value === 'number' && value >= min && value <= max;
const orNull = (check: (value: unknown) => boolean) => (value: unknown) =>
  value === null || check(value);
/** Whole milliseconds from 1970 to 9999. */
export const isRecordableTime = (value: unknown) =>
  Number.isInteger(value) && within(0, LATEST)(value);
const isAmount = orNull(within(0, LARGEST_AMOUNT));

const FIELDS: { readonly [K in keyof FixPiece]: (value: unknown) => boolean } = {
  time: isRecordableTime,
  lat: within(-90, 90),
  lon: within(-180, 180),
  accuracy: isAmount,
  altitude: orNull(within(-LARGEST_AMOUNT, LARGEST_AMOUNT)),
  altitudeAccuracy: isAmount,
  speed: isAmount,
  speedAccuracy: isAmount,
};
export const FIX_FIELDS = Object.keys(FIELDS) as readonly (keyof FixPiece)[];

/** An unknown field is refused, because dropping it would lose it without a word. */
function hasExactly(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return (
    Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key))
  );
}

/** Times are not compared: the phone's clock and that of the satellites can disagree. */
export function isSyncedRecording(value: unknown): value is SyncedRecording {
  if (!hasExactly(value, ['startedAt', 'endedAt', 'segments'])) return false;
  const { startedAt, endedAt, segments } = value;
  if (!isRecordableTime(startedAt) || !isRecordableTime(endedAt) || !Array.isArray(segments))
    return false;
  if (segments.length > MAX_SEGMENTS) return false;
  const [first] = segments as readonly { readonly cause?: unknown }[];
  const imported = first?.cause === 'IMPORT';
  const valid = segments.every(
    (segment: unknown, i) =>
      hasExactly(segment, ['cause', 'startedAt', 'endedAt', 'fixes']) &&
      (SEGMENT_CAUSES as readonly unknown[]).includes(segment.cause) &&
      (imported ? segment.cause === 'IMPORT' : segment.cause !== 'IMPORT') &&
      (imported || (segment.cause === 'START') === (i === 0)) &&
      isRecordableTime(segment.startedAt) &&
      orNull(isRecordableTime)(segment.endedAt) &&
      Number.isInteger(segment.fixes) &&
      within(0, MAX_FIXES)(segment.fixes),
  );
  if (!valid) return false;
  const fixes = fixCount(segments as SyncedSegment[]);
  return fixes > 0 && fixes <= MAX_FIXES;
}

export function isFixPiece(value: unknown): value is FixPiece {
  if (!hasExactly(value, FIX_FIELDS)) return false;
  const length = Array.isArray(value.time) ? value.time.length : 0;
  if (length < 1 || length > PIECE_FIXES) return false;
  return FIX_FIELDS.every((field) => {
    const list = value[field];
    return Array.isArray(list) && list.length === length && list.every(FIELDS[field]);
  });
}

export function fixCount(segments: readonly SyncedSegment[]): number {
  return segments.reduce((sum, { fixes }) => sum + fixes, 0);
}

export function pieceCount(fixes: number): number {
  return Math.ceil(fixes / PIECE_FIXES);
}

/** How many fixes piece `index` of a recording has; 0 when there is no such piece. */
export function pieceLength(fixes: number, index: number): number {
  return Math.max(0, Math.min(PIECE_FIXES, fixes - index * PIECE_FIXES));
}

export function toPiece(fixes: readonly RecordedFix[]): FixPiece {
  const list = <K extends keyof RecordedFix>(field: K) => fixes.map((fix) => fix[field] ?? null);
  return {
    time: fixes.map(({ time }) => time),
    lat: fixes.map(({ lat }) => lat),
    lon: fixes.map(({ lon }) => lon),
    accuracy: list('accuracy'),
    altitude: list('altitude'),
    altitudeAccuracy: list('altitudeAccuracy'),
    speed: list('speed'),
    speedAccuracy: list('speedAccuracy'),
  };
}

export function fromPiece(piece: FixPiece): RecordedFix[] {
  return piece.time.map(
    (_, i) =>
      Object.fromEntries(
        FIX_FIELDS.map((field) => [field, piece[field][i]]).filter(([, value]) => value !== null),
      ) as unknown as RecordedFix,
  );
}
