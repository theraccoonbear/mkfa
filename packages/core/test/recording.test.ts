import { expect, test } from 'vitest';
import {
  fixCount,
  fromPiece,
  isFixPiece,
  isSyncedRecording,
  MAX_FIXES,
  MAX_SEGMENTS,
  PIECE_FIXES,
  pieceCount,
  pieceLength,
  toPiece,
  type RecordedFix,
} from '../src/index.ts';
import { fix, START_TIME } from './track.ts';

const segment = (extra: object = {}) => ({
  cause: 'START',
  startedAt: START_TIME,
  endedAt: START_TIME + 9000,
  fixes: 9,
  ...extra,
});
const recording = (extra: object = {}) => ({
  startedAt: START_TIME,
  endedAt: START_TIME + 9000,
  segments: [segment()],
  ...extra,
});
const everything: RecordedFix = {
  ...fix(0, 0),
  accuracy: 3.7900924682617188,
  altitude: -12.300000000000011,
  altitudeAccuracy: 0,
  speed: 1.399999976158142,
  speedAccuracy: 5e-324,
};

test('a finished recording is accepted', () => {
  expect(isSyncedRecording(recording())).toBe(true);
  const cutOff = segment({ endedAt: null });
  const later = segment({ cause: 'RESTART', fixes: 0 });
  expect(isSyncedRecording(recording({ segments: [cutOff, later] }))).toBe(true);
});

test('a recording from a file consists of nothing else', () => {
  const imported = segment({ cause: 'IMPORT' });
  expect(isSyncedRecording(recording({ segments: [imported, imported] }))).toBe(true);
  for (const cause of ['START', 'RESUME']) {
    const other = segment({ cause });
    expect(isSyncedRecording(recording({ segments: [imported, other] }))).toBe(false);
    expect(isSyncedRecording(recording({ segments: [other, imported] }))).toBe(false);
  }
});

test('a phone whose clock is ahead of the satellites may end a recording before it starts', () => {
  expect(isSyncedRecording(recording({ endedAt: START_TIME - 60_000 }))).toBe(true);
});

const withSegment = (extra: object) => recording({ segments: [segment(extra)] });
test.each([
  ['no object', null],
  ['a list', []],
  ['a missing field', { startedAt: START_TIME, segments: [segment()] }],
  ['an unknown field', recording({ title: 'x' })],
  ['an unfinished one', recording({ endedAt: null })],
  ['a time as text', recording({ startedAt: String(START_TIME) })],
  ['half a millisecond', recording({ startedAt: START_TIME + 0.5 })],
  ['a time before 1970', recording({ startedAt: -1 })],
  ['a time after the year 9999', recording({ endedAt: Date.UTC(10_000, 0) })],
  ['no segment', recording({ segments: [] })],
  ['no fix', withSegment({ fixes: 0 })],
  [
    'a negative count',
    recording({ segments: [segment(), segment({ cause: 'RESUME', fixes: -1 })] }),
  ],
  ['a broken count', withSegment({ fixes: 1.5 })],
  ['too many fixes', withSegment({ fixes: MAX_FIXES + 1 })],
  [
    'too many fixes together',
    recording({
      segments: [segment({ fixes: MAX_FIXES }), segment({ cause: 'RESUME', fixes: 1 })],
    }),
  ],
  ['an unknown cause', withSegment({ cause: 'start' })],
  ['another cause first', withSegment({ cause: 'RESUME' })],
  ['two starts', recording({ segments: [segment(), segment()] })],
  ['an unknown field in a segment', withSegment({ id: 1 })],
  ['a segment without its end', withSegment({ endedAt: undefined })],
])('%s is no finished recording', (_name, value) => {
  expect(isSyncedRecording(value)).toBe(false);
});

test('a recording has a limited number of segments', () => {
  const many = (length: number) =>
    recording({
      segments: Array.from({ length }, (_, i) => segment(i > 0 ? { cause: 'RESUME' } : {})),
    });
  expect(isSyncedRecording(many(MAX_SEGMENTS))).toBe(true);
  expect(isSyncedRecording(many(MAX_SEGMENTS + 1))).toBe(false);
});

test('a piece keeps every field, missing ones and doubles through JSON', () => {
  const fixes = [everything, fix(1, 1.4), { ...fix(2, 2.8), speed: 0 }];
  const piece = toPiece(fixes);
  expect(isFixPiece(piece)).toBe(true);
  expect(piece.speed).toEqual([1.399999976158142, null, 0]);
  expect(fromPiece(JSON.parse(JSON.stringify(piece)))).toStrictEqual(fixes);
});

test.each([
  ['a missing field', { speed: undefined }],
  ['an unknown field', { heading: [1] }],
  ['lists of different length', { speed: [1, 2] }],
  ['no fix', Object.fromEntries(Object.keys(toPiece([])).map((key) => [key, []]))],
  ['no list', { lat: 43 }],
  ['no position', { lat: [null] }],
  ['a latitude beyond the pole', { lat: [90.00000000000001] }],
  ['a longitude beyond the date line', { lon: [-180.00000000000003] }],
  ['a number as text', { lon: ['1'] }],
  ['NaN', { altitude: [NaN] }],
  ['infinity', { altitude: [JSON.parse('-1e999')] }],
  ['a negative accuracy', { accuracy: [-1] }],
  ['a negative speed', { speed: [-0.1] }],
  ['half a millisecond', { time: [START_TIME + 0.5] }],
])('%s is no piece', (_name, extra) => {
  expect(isFixPiece({ ...toPiece([everything]), ...extra })).toBe(false);
});

test('a piece has a limited number of fixes', () => {
  const piece = (length: number) => toPiece(Array.from({ length }, () => everything));
  expect(isFixPiece(piece(PIECE_FIXES))).toBe(true);
  expect(isFixPiece(piece(PIECE_FIXES + 1))).toBe(false);
});

test('fixes are divided into pieces', () => {
  expect(fixCount([segment({ fixes: 3 }), segment({ fixes: 4 })] as never)).toBe(7);
  expect([1, 1000, 1001, 43_200].map(pieceCount)).toEqual([1, 1, 2, 44]);
  expect([0, 43, 44].map((index) => pieceLength(43_200, index))).toEqual([1000, 200, 0]);
});
