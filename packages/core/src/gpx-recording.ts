import type { Geoid } from './geoid.ts';
import { formatGpxPoint, GPX_HEAD, type Gpx, type GpxPoint } from './gpx.ts';
import { isValidLatLon } from './latlon.ts';
import {
  isRecordableTime,
  LARGEST_AMOUNT,
  MAX_SEGMENTS,
  type RecordedFix,
  type SyncedRecording,
} from './recording.ts';
import type { SegmentedPoint } from './track.ts';

// What a recording and a GPX file have in common, and what gets lost (ADR-1042).

/** Most recordings that one file adds. */
export const MAX_GPX_RECORDINGS = 100;

/** The text of a GPX file, page by page, so that a long recording is never in memory as a whole. */
export interface RecordingWriter {
  /** The text for the next fixes, in the order they were recorded. */
  add(fixes: Iterable<SegmentedPoint>): string;
  /** The rest of the file. */
  end(): string;
  /** Fixes written so far: those without a valid position are left out. */
  readonly points: number;
  /** Whether one of them has an elevation. */
  readonly elevations: boolean;
}

/**
 * One track, with a track segment for each segment that has fixes. Elevations are
 * rounded to centimetres; positions and times keep every digit. The accuracies
 * and the measured speed have no element in GPX 1.1 and are left out.
 */
export function recordingWriter(geoid: Geoid): RecordingWriter {
  let started = false;
  let segment: number | undefined;
  let points = 0;
  let elevations = false;
  const start = () => {
    if (started) return [];
    started = true;
    return [...GPX_HEAD, '<trk>'];
  };
  return {
    add(fixes) {
      const lines = start();
      for (const fix of fixes) {
        const { lat, lon, time } = fix;
        if (!isValidLatLon(fix) || !isRecordableTime(time)) continue;
        if (fix.segment !== segment) {
          if (segment !== undefined) lines.push('</trkseg>');
          lines.push('<trkseg>');
          segment = fix.segment;
        }
        const elevation = geoid.elevation(fix);
        const point: GpxPoint = {
          lat,
          lon,
          time,
          ...(elevation !== undefined && { elevation: Math.round(elevation * 100) / 100 }),
        };
        lines.push(formatGpxPoint(point));
        points++;
        elevations ||= elevation !== undefined;
      }
      return lines.map((line) => `${line}\n`).join('');
    },
    end() {
      const lines: string[] = start();
      if (segment !== undefined) lines.push('</trkseg>');
      lines.push('</trk>', '</gpx>', '');
      return lines.join('\n');
    },
    get points() {
      return points;
    },
    get elevations() {
      return elevations;
    },
  };
}

/** A recording from a file. `segments[].fixes` counts those in `fixes`, in their order. */
export interface ImportedRecording extends SyncedRecording {
  readonly fixes: readonly RecordedFix[];
}

export interface GpxRecordings {
  readonly recordings: readonly ImportedRecording[];
  /** Points left out because they have no time, or one before 1970. */
  readonly withoutTime: number;
}

/**
 * Why no recording can be made of a file. `noTrack`: it has no track points,
 * perhaps only planned routes or waypoints; `noTimes`: none of its points has a
 * time; `manyTracks`, `manySegments`: over a limit.
 */
export type GpxObstacle = 'noTrack' | 'noTimes' | 'manyTracks' | 'manySegments';

/**
 * A recording for each track, since that is what the schema calls a track, with
 * a segment for each track segment. Points stay in the order of the file. Nothing
 * is made up: a point without a time is left out, one without an elevation gets
 * no altitude. A segment lasts from its earliest to its latest time.
 */
export function recordingsFrom(gpx: Gpx, geoid: Geoid): GpxRecordings | GpxObstacle {
  const recordings: ImportedRecording[] = [];
  let points = 0;
  let kept = 0;
  for (const track of gpx.tracks) {
    const segments: SyncedRecording['segments'][number][] = [];
    const fixes: RecordedFix[] = [];
    let startedAt = Infinity;
    let endedAt = -Infinity;
    for (const segment of track.segments) {
      const before = fixes.length;
      let first = Infinity;
      let last = -Infinity;
      for (const point of segment) {
        points++;
        const { lat, lon, time, elevation } = point;
        if (time === undefined || !isRecordableTime(time)) continue;
        const altitude = elevation === undefined ? NaN : elevation + geoid.height(point);
        fixes.push(
          Math.abs(altitude) <= LARGEST_AMOUNT ? { time, lat, lon, altitude } : { time, lat, lon },
        );
        first = Math.min(first, time);
        last = Math.max(last, time);
      }
      if (fixes.length === before) continue;
      segments.push({
        // GPX does not say what began a segment; its schema names both a pause and lost signal.
        cause: segments.length === 0 ? 'START' : 'RESUME',
        startedAt: first,
        endedAt: last,
        fixes: fixes.length - before,
      });
      startedAt = Math.min(startedAt, first);
      endedAt = Math.max(endedAt, last);
    }
    if (segments.length > MAX_SEGMENTS) return 'manySegments';
    if (fixes.length === 0) continue;
    kept += fixes.length;
    if (recordings.push({ startedAt, endedAt, segments, fixes }) > MAX_GPX_RECORDINGS) {
      return 'manyTracks';
    }
  }
  if (points === 0) return 'noTrack';
  if (kept === 0) return 'noTimes';
  return { recordings, withoutTime: points - kept };
}
