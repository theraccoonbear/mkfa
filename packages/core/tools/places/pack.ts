import { createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { distance } from '../../src/distance.ts';
import type { Outline } from '../../src/land/outline.ts';
import { PLACE_KINDS } from '../../src/saved-places/kinds.ts';
import { wordsOf } from '../../src/saved-places/names.ts';
import { squareOf, type KnownPlace } from '../../src/saved-places/place-data.ts';
import { MAGIC, PARTS, type PlaceFileHead } from '../../src/saved-places/place-file.ts';

/** About 28 km by 20 km: four of them hold what is within 12 km of a position. */
const SIDE = 0.25;
const packed = (data: string | Buffer) => deflateRawSync(data, { level: 9 });
const byOrder = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** One place for the same words and kinds within a kilometre: maps have parks and trails in parts. */
export function withoutRepeats(places: readonly KnownPlace[]): KnownPlace[] {
  const kept = new Map<string, KnownPlace[]>();
  return places.filter((place) => {
    const key = `${[...wordsOf(place.name)].join(' ')}|${place.kinds.join()}`;
    const same = kept.get(key) ?? [];
    if (same.some((other) => distance(other, place) < 1000)) return false;
    kept.set(key, [...same, place]);
    return true;
  });
}

/** A file as `readPlaceFile` reads it. The same places give the same bytes, in whatever order. */
export function packPlaces(
  places: readonly KnownPlace[],
  about: { readonly source: string; readonly date: string; readonly outlines: readonly Outline[] },
): Buffer {
  const squares = new Map<string, KnownPlace[]>();
  const sorted = places
    .map((place) => ({ ...place, name: place.name.replace(/\s+/g, ' ').trim() }))
    .sort((a, b) => byOrder(a.name, b.name) || a.lat - b.lat || a.lon - b.lon);
  for (const place of sorted) {
    const key = `${squareOf(place.lat, SIDE)},${squareOf(place.lon, SIDE)}`;
    squares.set(key, [...(squares.get(key) ?? []), place]);
  }
  const ordered = [...squares].sort(([a], [b]) => byOrder(a, b));

  const words = new Map<string, { names: number; squares: number[] }>();
  ordered.forEach(([, content], number) => {
    for (const { name } of content)
      for (const word of wordsOf(name)) {
        const line = words.get(word) ?? { names: 0, squares: [] };
        line.names += 1;
        if (line.squares.at(-1) !== number) line.squares.push(number);
        words.set(word, line);
      }
  });
  const wordLines = [...words]
    .sort(([a], [b]) => byOrder(a, b))
    .map(([word, line]) => {
      const steps = line.squares.map((number, i) => number - (line.squares[i - 1] ?? 0));
      return `${word} ${line.names} ${steps.join()}`;
    });

  const packedSquares = ordered.map(([key, content]) => {
    const names = Buffer.from(content.map(({ name }) => name).join('\n'));
    const numbers = Buffer.alloc(6 * content.length);
    const part = (degrees: number) =>
      Math.round((degrees / SIDE - squareOf(degrees, SIDE)) * PARTS);
    content.forEach(({ kinds, lat, lon }, i) => {
      const bits = kinds.reduce((sum, kind) => sum | (1 << PLACE_KINDS.indexOf(kind)), 0);
      numbers.writeUInt16LE(bits, 2 * i);
      numbers.writeUInt16LE(part(lat), 2 * (content.length + i));
      numbers.writeUInt16LE(part(lon), 2 * (2 * content.length + i));
    });
    const length = Buffer.alloc(4);
    length.writeUInt32LE(names.length);
    const [row, column] = key.split(',').map(Number) as [number, number];
    return { row, column, bytes: packed(Buffer.concat([length, names, numbers])) };
  });

  const body = [packed(wordLines.join('\n')), ...packedSquares.map(({ bytes }) => bytes)];
  const digest = createHash('sha256').update(JSON.stringify(about.outlines));
  for (const part of body) digest.update(part);
  const head: PlaceFileHead = {
    version: `${about.date}-${digest.digest('hex').slice(0, 8)}`,
    source: about.source,
    kinds: PLACE_KINDS,
    names: places.length,
    side: SIDE,
    squares: packedSquares.map(({ row, column, bytes }) => [row, column, bytes.length]),
    outlines: about.outlines,
  };
  const packedHead = packed(JSON.stringify(head));
  const lengths = Buffer.alloc(8);
  lengths.writeUInt32LE(packedHead.length, 0);
  lengths.writeUInt32LE((body[0] as Buffer).length, 4);
  return Buffer.concat([Buffer.from(MAGIC, 'latin1'), lengths, packedHead, ...body]);
}
