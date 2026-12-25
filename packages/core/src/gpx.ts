import { isValidLatLon, type LatLon } from './latlon.ts';
import { readXmlInSteps, XmlError } from './xml.ts';

export interface GpxPoint extends LatLon {
  /** Milliseconds since the Unix epoch. */
  readonly time?: number;
  /** Metres above mean sea level. */
  readonly elevation?: number;
  /** Refuses a recorded point, whose altitude is above the ellipsoid (ADR-1036). */
  readonly altitude?: never;
}

/** Points recorded without a gap. */
export type GpxSegment = readonly GpxPoint[];

export interface GpxTrack {
  readonly name?: string;
  readonly segments: readonly GpxSegment[];
}

export interface Gpx {
  readonly name?: string;
  readonly tracks: readonly GpxTrack[];
}

/**
 * Why a file is not read. `foreign`: not GPX at all; `version`: GPX, but not
 * 1.1; `damaged`: malformed or invalid; `large`: over a limit.
 */
export type GpxFault = 'foreign' | 'version' | 'damaged' | 'large';

/**
 * The file is not one we read, or the data cannot be written as GPX. The message
 * can quote the file, positions included: only the other fields are for the user.
 */
export class GpxError extends Error {
  override name = 'GpxError';
  readonly #fault: GpxFault | undefined;
  readonly #line: number | undefined;

  constructor(message: string, fault?: GpxFault, line?: number) {
    super(message);
    this.#fault = fault;
    this.#line = line;
  }

  get fault(): GpxFault | undefined {
    return this.#fault;
  }

  /** Where the file is damaged, from 1. */
  get line(): number | undefined {
    return this.#line;
  }
}

/** Longest file read, in UTF-16 code units. */
export const MAX_GPX_LENGTH = 64 * 1024 * 1024;
/** Most tracks, segments and points read from one file, counted together. */
export const MAX_GPX_ITEMS = 500_000;

const MAX_NUMBER_LENGTH = 400;
const NAMESPACE = 'http://www.topografix.com/GPX/1/1';

const POINT = 'gpx/trk/trkseg/trkpt';
const CONTAINERS = new Set(['gpx', 'gpx/metadata', 'gpx/trk', 'gpx/trk/trkseg', POINT]);
const VALUES = new Set(['gpx/metadata/name', 'gpx/trk/name', `${POINT}/ele`, `${POINT}/time`]);

/**
 * Reads the tracks of a GPX 1.1 file; waypoints, planned routes and extensions
 * are ignored. The text must already be decoded from the file's encoding.
 * Throws GpxError for anything malformed, invalid or over the limits.
 */
export function readGpx(text: string): Gpx {
  const steps = readGpxInSteps(text);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/**
 * readGpx for a caller that has something else to do in between, such as an app
 * that must answer to touch. Yields the share of the file that has been read.
 */
export function* readGpxInSteps(text: string): Generator<number, Gpx> {
  if (text.length > MAX_GPX_LENGTH) {
    throw new GpxError(`the file is longer than ${MAX_GPX_LENGTH} characters`, 'large');
  }
  const progress: { fault: GpxFault } = { fault: 'foreign' };
  try {
    return yield* read(text, progress);
  } catch (error) {
    if (!(error instanceof XmlError)) throw error;
    const line = lineAt(text, error.at);
    throw new GpxError(`line ${line}: ${error.message}`, progress.fault, line);
  }
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** `progress.fault` is what an error at this moment means. */
function* read(text: string, progress: { fault: GpxFault }): Generator<number, Gpx> {
  const tracks: { name?: string; segments: GpxPoint[][] }[] = [];
  const gpx: Mutable<Gpx> = { tracks };
  /** Path of each open element, or undefined when it is one we ignore. */
  const paths: (string | undefined)[] = [];
  let point: Mutable<GpxPoint> = { lat: 0, lon: 0 };
  let value = '';
  let items = 0;

  function countItem(at: number): void {
    if (++items > MAX_GPX_ITEMS) {
      progress.fault = 'large';
      throw new XmlError(`more than ${MAX_GPX_ITEMS} tracks, segments and points`, at);
    }
  }

  function setOnce<T, K extends keyof T>(target: T, key: K, content: T[K], at: number): void {
    if (target[key] !== undefined) throw new XmlError(`repeated ${String(key)}`, at);
    target[key] = content;
  }

  const steps = readXmlInSteps(text, {
    open(localName, namespace, attributes, at) {
      const parent = paths.at(-1);
      if (paths.length === 0) {
        if (localName !== 'gpx') throw new XmlError('not a GPX file', at);
        if (namespace !== NAMESPACE) {
          progress.fault = 'version';
          throw new XmlError(`not GPX 1.1: its namespace is ${quote(namespace ?? '')}`, at);
        }
        progress.fault = 'damaged';
      }
      if (parent !== undefined && VALUES.has(parent)) {
        throw new XmlError(`unexpected element in ${lastName(parent)}`, at);
      }
      let path: string | undefined;
      if (namespace === NAMESPACE && (parent !== undefined || paths.length === 0)) {
        path = parent === undefined ? localName : `${parent}/${localName}`;
        if (!CONTAINERS.has(path) && !VALUES.has(path)) path = undefined;
      }
      paths.push(path);
      value = '';
      if (path === 'gpx/trk') {
        countItem(at);
        tracks.push({ segments: [] });
      } else if (path === 'gpx/trk/trkseg') {
        countItem(at);
        tracks.at(-1)?.segments.push([]);
      } else if (path === POINT) {
        countItem(at);
        point = {
          lat: parseCoordinate(attributes, 'lat', at),
          lon: parseCoordinate(attributes, 'lon', at),
        };
        tracks.at(-1)?.segments.at(-1)?.push(point);
      }
    },
    text(content) {
      const path = paths.at(-1);
      if (path !== undefined && VALUES.has(path)) value += content;
    },
    close(at) {
      const path = paths.pop();
      if (path === 'gpx/metadata/name') {
        setOnce(gpx, 'name', value, at);
      } else if (path === 'gpx/trk/name') {
        setOnce(tracks.at(-1) as Mutable<GpxTrack>, 'name', value, at);
      } else if (path === `${POINT}/ele`) {
        const elevation = parseDecimal(value);
        if (!Number.isFinite(elevation)) {
          throw new XmlError(`invalid elevation ${quote(value)}`, at);
        }
        setOnce(point, 'elevation', elevation, at);
      } else if (path === `${POINT}/time`) {
        const time = parseTime(value);
        if (Number.isNaN(time)) throw new XmlError(`invalid time ${quote(value)}`, at);
        setOnce(point, 'time', time, at);
      }
    },
  });
  for (const offset of steps) yield offset / text.length;
  return gpx;
}

function lineAt(text: string, offset: number): number {
  let line = 1;
  for (let i = text.indexOf('\n'); i >= 0 && i < offset; i = text.indexOf('\n', i + 1)) line++;
  return line;
}

function lastName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** Shortened, since it comes from the file and ends up in an error message. */
function quote(value: string): string {
  return JSON.stringify(value.length > 60 ? `${value.slice(0, 60)}...` : value);
}

function parseCoordinate(
  attributes: ReadonlyMap<string, string>,
  key: 'lat' | 'lon',
  at: number,
): number {
  const text = attributes.get(key);
  if (text === undefined) throw new XmlError(`a track point has no ${key}`, at);
  const degrees = parseDecimal(text);
  if (!isValidLatLon({ lat: 0, lon: 0, [key]: degrees })) {
    throw new XmlError(`invalid ${key} ${quote(text)}`, at);
  }
  return degrees;
}

/**
 * The schema's decimal, plus an exponent: programs that print the shortest form
 * of a float write 0.00001 as 1e-5. NaN if the text is neither.
 */
function parseDecimal(text: string): number {
  const trimmed = text.trim();
  if (trimmed.length > MAX_NUMBER_LENGTH) return NaN;
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed) ? Number(trimmed) : NaN;
}

const DATE_TIME =
  /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.(\d+))?(?:Z|([+-])(\d\d):(\d\d))?$/;

/**
 * The schema's dateTime, as UTC when it names no zone, cut to milliseconds; NaN
 * if it is not one. Date.parse is not used because engines differ in what they
 * accept.
 */
function parseTime(text: string): number {
  const trimmed = text.trim();
  const match = trimmed.length > MAX_NUMBER_LENGTH ? null : DATE_TIME.exec(trimmed);
  if (!match) return NaN;
  const part = (i: number) => Number(match[i] ?? 0);
  const [year, month, day, hour, minute, second] = [1, 2, 3, 4, 5, 6].map(part) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const milliseconds = Number((match[7] ?? '').slice(0, 3).padEnd(3, '0'));
  const zone = part(9) * 60 + part(10);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  const valid =
    year >= 1 &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day &&
    (hour <= 23 || (hour === 24 && minute + second + Number(match[7] ?? 0) === 0)) &&
    minute <= 59 &&
    second <= 59 &&
    part(10) <= 59 &&
    zone <= 14 * 60;
  if (!valid) return NaN;
  const offset = match[8] === '-' ? -zone : zone;
  return date.getTime() + ((hour * 60 + minute - offset) * 60 + second) * 1000 + milliseconds;
}

/** The lines of a file before the name or the first track. */
export const GPX_HEAD = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  `<gpx xmlns="${NAMESPACE}" version="1.1" creator="mkfa">`,
] as const;

/** Writes a GPX 1.1 file. Throws GpxError for a point GPX cannot represent. */
export function writeGpx(gpx: Gpx): string {
  const lines: string[] = [...GPX_HEAD];
  if (gpx.name !== undefined) {
    lines.push(`<metadata><name>${escapeText(gpx.name)}</name></metadata>`);
  }
  for (const track of gpx.tracks) {
    lines.push('<trk>');
    if (track.name !== undefined) lines.push(`<name>${escapeText(track.name)}</name>`);
    for (const segment of track.segments) {
      lines.push('<trkseg>');
      for (const point of segment) lines.push(formatGpxPoint(point));
      lines.push('</trkseg>');
    }
    lines.push('</trk>');
  }
  lines.push('</gpx>', '');
  return lines.join('\n');
}

/** The line of a track point. Throws GpxError for one that GPX cannot represent. */
export function formatGpxPoint(point: GpxPoint): string {
  const { lat, lon, elevation, time } = point;
  if (!isValidLatLon(point)) throw new GpxError(`invalid position ${lat}, ${lon}`);
  // the schema excludes 180, which is the same meridian as -180
  let xml = `<trkpt lat="${formatDecimal(lat)}" lon="${formatDecimal(lon === 180 ? -180 : lon)}">`;
  if (elevation !== undefined) {
    if (!Number.isFinite(elevation)) throw new GpxError(`invalid elevation ${elevation}`);
    xml += `<ele>${formatDecimal(elevation)}</ele>`;
  }
  if (time !== undefined) xml += `<time>${formatTime(time)}</time>`;
  return `${xml}</trkpt>`;
}

/** All digits of the number without an exponent, which the schema excludes. */
function formatDecimal(value: number): string {
  const text = String(value);
  const match = /^(-?)(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(text);
  if (!match) return text;
  const [, sign, integer, fraction = '', exponentText] = match;
  const digits = `${integer}${fraction}`;
  const exponent = Number(exponentText);
  return exponent < 0
    ? `${sign}0.${'0'.repeat(-exponent - 1)}${digits}`
    : `${sign}${digits.padEnd(exponent + 1, '0')}`;
}

function formatTime(time: number): string {
  const date = new Date(time);
  const year = date.getUTCFullYear();
  if (!(year >= 1 && year <= 9999)) throw new GpxError(`invalid time ${time}`);
  return date.toISOString();
}

const NOT_XML = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu;

/** Characters that XML cannot hold become U+FFFD, so that a name never blocks an export. */
function escapeText(text: string): string {
  return text
    .replace(NOT_XML, '\u{FFFD}')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\r/g, '&#13;');
}
