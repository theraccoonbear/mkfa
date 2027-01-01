import { inflateSync, strFromU8 } from 'fflate';
import type { Outline } from '../land/outline.ts';
import { PLACE_KINDS, type PlaceKind } from './kinds.ts';
import {
  byWord,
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

/** Reads a file of places. Holds the packed file, its words, and a few squares around the last lookups. */
export function readPlaceFile(file: Uint8Array): PlaceData {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (strFromU8(file.subarray(0, MAGIC.length), true) !== MAGIC)
    throw new Error('not a place file');
  let at = MAGIC.length + 8;
  const next = (bytes: number) => file.subarray(at, (at += bytes));
  const head = JSON.parse(
    strFromU8(inflateSync(next(view.getUint32(MAGIC.length, true)))),
  ) as PlaceFileHead;
  const words = strFromU8(inflateSync(next(view.getUint32(MAGIC.length + 4, true))));
  const squares = head.squares.map(([row, column, bytes]) => ({
    row,
    column,
    packed: next(bytes),
  }));
  const numberOf = new Map(squares.map(({ row, column }, number) => [`${row},${column}`, number]));
  const kindOf = head.kinds.map((name) => PLACE_KINDS.find((kind) => kind === name));

  const kept = new Map<number, ByWord>();
  function square(number: number): ByWord {
    const content = kept.get(number) ?? byWord(unpack(number));
    kept.delete(number);
    kept.set(number, content);
    for (const oldest of kept.keys()) {
      if (kept.size <= KEPT) break;
      kept.delete(oldest);
    }
    return content;
  }
  function unpack(number: number): KnownPlace[] {
    const { row, column, packed } = squares[number] as (typeof squares)[number];
    const bytes = inflateSync(packed);
    const numbers = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const end = 4 + numbers.getUint32(0, true);
    const names = strFromU8(bytes.subarray(4, end)).split('\n');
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

  return {
    version: head.version,
    names: head.names,
    namesWith: (word) => lineOf(word).names,
    metresToArea: (position) => metresToOutlines(position, head.outlines),
    near(position, metres, wanted) {
      const around = squaresNear(position, metres, head.side).flatMap(
        (key) => numberOf.get(key) ?? [],
      );
      return pickNear(around.map(square), position, metres, wanted);
    },
    named(wanted) {
      const [rarest] = [...wanted].map(lineOf).sort((a, b) => a.names - b.names);
      if (!rarest?.names) return [];
      let number = 0;
      return rarest.squares
        .split(',')
        .map((step) => (number += Number(step)))
        .flatMap((each) => pickNamed(square(each), wanted));
    },
  };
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
