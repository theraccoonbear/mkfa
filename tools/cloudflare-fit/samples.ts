// Made-up bodies of requests for the measurements of ADR-1055.
/* eslint-disable @typescript-eslint/no-non-null-assertion -- indices are within bounds */
import { deflateRawSync, gzipSync } from 'node:zlib';
import type { FixPiece } from '../../packages/core/src/recording.ts';
import { walk } from '../../server/test/recordings/track.ts';

const PIECE = 1000;

// A walk like a real one, and about the longest JSON that is accepted.
export const typical = walk([PIECE]).pieces[0]!;
const long = (value: number) => Array.from({ length: PIECE }, (_, i) => value * (1 + i * 1e-13));
export const longest: FixPiece = {
  ...typical,
  lat: long(-1.234567890123456e-101),
  lon: long(-1.234567890123456e-102),
  accuracy: long(1.234567890123456e-103),
  altitude: long(-1.234567890123456e-104),
  altitudeAccuracy: long(1.234567890123456e-105),
  speed: long(1.234567890123456e-106),
  speedAccuracy: long(1.234567890123456e-107),
};
export const part = (piece: FixPiece, length: number) =>
  Object.fromEntries(Object.entries(piece).map(([field, list]) => [field, list.slice(0, length)]));
export const pack = (piece: FixPiece) =>
  new Uint8Array(
    new Float64Array(
      Object.values(piece).flatMap((list) => list.map((v: number | null) => v ?? NaN)),
    ).buffer,
  );
/** The first bytes of all numbers, then the second ones, as worker.ts expects it. */
const regrouped = (bytes: Uint8Array) =>
  bytes.map((_, i) => bytes[(i % (bytes.length / 8)) * 8 + Math.floor(i / (bytes.length / 8))]!);
/** What the app could send instead of plain JSON. */
export const SENT: Record<string, (piece: FixPiece) => Uint8Array> = {
  gzip: (piece) => gzipSync(JSON.stringify(piece)),
  deflated: (piece) => deflateRawSync(regrouped(pack(piece))),
};
export const text = JSON.stringify(typical);
export const longText = JSON.stringify(longest);
const latest = Date.UTC(10_000, 0) - 1;
export const recording = (length: number) => ({
  startedAt: latest,
  endedAt: latest,
  segments: Array.from({ length }, (_, i) => ({
    cause: i === 0 ? 'START' : 'RESTART',
    startedAt: latest - i,
    endedAt: latest - i,
    fixes: 200,
  })),
});
export const segments = JSON.stringify(recording(5000));
export const kb = (body: string) => `${Math.round(body.length / 1000)} KB`;
