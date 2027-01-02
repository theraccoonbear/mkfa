import { Inflate, strFromU8 } from 'fflate';
import { finish, type Steps } from '../steps.ts';
import type { Outline } from '../land/outline.ts';
import type { LatLon } from '../latlon.ts';
import { PLACE_KINDS, type PlaceKind } from './kinds.ts';
import {
  byWordInSteps,
  metresToOutlines,
  pickNamed,
  pickNear,
  squaresNear,
  type ByWord,
  type KnownPlace,
  type PlaceData,
} from './place-data.ts';

/**
 * A file of places (ADR-1208), read without unpacking all of it:
 *
 * - `MAGIC`, then the lengths of the next two parts, 4 bytes each, little-endian;
 * - the head, JSON (`PlaceFileHead`), packed (raw deflate, as all parts);
 * - the words, packed: a line for each, sorted by UTF-16 code units, with the word, the number of names that have
 *   it, and the squares where they are, as differences between their numbers in the head;
 * - the squares, each packed: 4 bytes for the length of the names, the names, one a line, and for all
 *   places, 2 bytes each: bits for the kinds, then latitudes, then longitudes, as parts of the square.
 */
export const MAGIC = 'mkfaPLC1';
/** A position is stored as this many parts of a square. */
export const PARTS = 65_535;

export interface PlaceFileHead {
  readonly version: string;
  readonly source: string;
  /** What the bits of a place stand for, the lowest first. */
  readonly kinds: readonly string[];
  readonly names: number;
  /** Side of a square in degrees. */
  readonly side: number;
  /** Row, column and packed length of each. */
  readonly squares: readonly (readonly [row: number, column: number, bytes: number])[];
  readonly outlines: readonly Outline[];
}

/** Squares kept unpacked. A lookup touches four at most, and the next one is often nearby. */
const KEPT = 8;

/** Bytes that are unpacked, or turned into text, in one step. */
const STEP_BYTES = 8192;

/** Reads a file of places. Holds the packed file, its words, and a few squares around the last lookups. */
export const readPlaceFile = (file: Uint8Array): PlaceData => finish(readPlaceFileInSteps(file));

/** The version of a file, without reading the rest of it. */
export const placeFileVersion = (file: Uint8Array): string => finish(readHead(file)).head.version;

function* readHead(file: Uint8Array): Steps<{ head: PlaceFileHead; words: number; at: number }> {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (strFromU8(file.subarray(0, MAGIC.length), true) !== MAGIC)
    throw new Error('not a place file');
  const start = MAGIC.length + 8;
  const at = start + view.getUint32(MAGIC.length, true);
  const head = JSON.parse(strFromU8(yield* unpacked(file.subarray(start, at)))) as PlaceFileHead;
  return { head, words: view.getUint32(MAGIC.length + 4, true), at };
}

export function* readPlaceFileInSteps(file: Uint8Array): Steps<PlaceData> {
  const { head, words: wordBytes, at: start } = yield* readHead(file);
  let at = start;
  const next = (bytes: number) => file.subarray(at, (at += bytes));
  const words = yield* textOf(yield* unpacked(next(wordBytes)));
  const squares = head.squares.map(([row, column, bytes]) => ({
    row,
    column,
    packed: next(bytes),
  }));
  const numberOf = new Map(squares.map(({ row, column }, number) => [`${row},${column}`, number]));
  const kindOf = head.kinds.map((name) => PLACE_KINDS.find((kind) => kind === name));

  const kept = new Map<number, ByWord>();
  const square = (number: number) => finish(squareInSteps(number));
  function* squareInSteps(number: number): Steps<ByWord> {
    const content = kept.get(number) ?? (yield* byWordInSteps(yield* placesOf(number)));
    kept.delete(number);
    kept.set(number, content);
    for (const oldest of kept.keys()) {
      if (kept.size <= KEPT) break;
      kept.delete(oldest);
    }
    return content;
  }
  function* placesOf(number: number): Steps<KnownPlace[]> {
    const { row, column, packed } = squares[number] as (typeof squares)[number];
    const bytes = yield* unpacked(packed);
    const numbers = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const end = 4 + numbers.getUint32(0, true);
    const names = (yield* textOf(bytes.subarray(4, end))).split('\n');
    yield;
    const read = (which: number, i: number) =>
      numbers.getUint16(end + 2 * (which * names.length + i), true);
    return names.map((name, i) => {
      const bits = read(0, i);
      return {
        name,
        kinds: kindOf.filter((kind, bit): kind is PlaceKind => !!kind && (bits & (1 << bit)) !== 0),
        lat: (row + read(1, i) / PARTS) * head.side,
        lon: (column + read(2, i) / PARTS) * head.side,
        source: head.source,
      };
    });
  }

  const lines = new Map<string, { readonly names: number; readonly squares: string }>();
  function lineOf(word: string) {
    let line = lines.get(word);
    if (!line) {
      const [found, names = '0', where = ''] = search(words, word).split(' ');
      line = found === word ? { names: Number(names), squares: where } : { names: 0, squares: '' };
      lines.set(word, line);
    }
    return line;
  }

  const squaresAround = (position: LatLon, metres: number) =>
    squaresNear(position, metres, head.side).flatMap((key) => numberOf.get(key) ?? []);
  /** The places found by name last, so that `prepare` is of use when they are in many squares. */
  let last: { readonly words: string; readonly places: readonly KnownPlace[] } | undefined;
  function* namedInSteps(wanted: ReadonlySet<string>): Steps<readonly KnownPlace[]> {
    const key = [...wanted].join(' ');
    if (last?.words === key) return last.places;
    const places: KnownPlace[] = [];
    const [rarest] = [...wanted].map(lineOf).sort((a, b) => a.names - b.names);
    let number = 0;
    for (const step of rarest?.names ? rarest.squares.split(',') : []) {
      number += Number(step);
      places.push(...pickNamed(yield* squareInSteps(number), wanted));
      yield;
    }
    last = { words: key, places };
    return places;
  }

  return {
    version: head.version,
    names: head.names,
    namesWith: (word) => lineOf(word).names,
    metresToArea: (position) => metresToOutlines(position, head.outlines),
    near: (position, metres, wanted) =>
      pickNear(squaresAround(position, metres).map(square), position, metres, wanted),
    named: (wanted) => finish(namedInSteps(wanted)),
    *prepare(wanted, near) {
      if (!near) yield* namedInSteps(wanted);
      else for (const number of squaresAround(near.at, near.metres)) yield* squareInSteps(number);
    },
  };
}

/** Unpacks raw deflate. */
function* unpacked(packed: Uint8Array): Steps<Uint8Array> {
  const parts: Uint8Array[] = [];
  const inflate = new Inflate((part) => parts.push(part));
  for (let at = 0; at < packed.length; at += STEP_BYTES) {
    inflate.push(packed.subarray(at, at + STEP_BYTES), at + STEP_BYTES >= packed.length);
    yield;
  }
  const all = new Uint8Array(parts.reduce((total, { length }) => total + length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

const NEWLINE = 10;

/** Text in UTF-8, line by line, so that no character is cut. */
function* textOf(bytes: Uint8Array): Steps<string> {
  const parts: string[] = [];
  for (let at = 0; at < bytes.length;) {
    const newline = bytes.indexOf(NEWLINE, at + STEP_BYTES);
    const end = newline < 0 ? bytes.length : newline + 1;
    parts.push(strFromU8(bytes.subarray(at, end)));
    at = end;
    yield;
  }
  return parts.join('');
}

/** The line of sorted text that starts with a word, or another one when there is none. */
function search(text: string, word: string): string {
  let from = 0;
  let to = text.length;
  for (;;) {
    const middle = (from + to) >> 1;
    const start = middle === 0 ? 0 : text.lastIndexOf('\n', middle - 1) + 1;
    const newline = text.indexOf('\n', start);
    const end = newline < 0 ? text.length : newline;
    const line = text.slice(start, end);
    const at = line.slice(0, line.indexOf(' '));
    if (at === word) return line;
    if (at < word) from = end + 1;
    else to = start;
    if (from >= to) return line;
  }
}
