import type { ImportedRecording, SEGMENT_CAUSES, SegmentedPoint } from '@mkfa/core';

/** The recordings on this device. Nothing in this file is specific to one platform. */
export interface Recordings {
  /** All that are finished, newest first, without reading their fixes. */
  finished(): Promise<FinishedRecording[]>;
  find(recording: number): Promise<Recording | null>;
  /**
   * The next fixes of a recording after the fix with this id, in the order they
   * came. May return only some of them: read on until there are none.
   */
  fixes(recording: number, after: number): Promise<Fix[]>;
  /**
   * What was noted beside the fixes of a recording, in the order it was noted (ADR-1159).
   * Null when nothing was: by another platform, by an older version, or in a file.
   */
  events(recording: number): Promise<RecorderEvent[] | null>;
  /**
   * Keeps what was calculated for a finished recording, all of it or nothing.
   * Has no effect when the recording is gone.
   */
  saveSummary(recording: number, summary: Summary): Promise<void>;
  /**
   * Adds finished recordings from a file, all of them or nothing, also when the
   * app ends. Does not disturb a recording that is running. The new ids, in order.
   */
  add(recordings: readonly ImportedRecording[]): Promise<number[]>;
  /** Removes a recording with all its fixes for good. Fails when it is unfinished. */
  remove(recording: number): Promise<void>;
}

/** What a platform says about recording a route. */
export interface Recorder extends Recordings {
  /** False where nothing can be recorded; every other member then fails. */
  readonly available: boolean;
  access(): Promise<Access>;
  /** Shows the system's questions, as far as it still shows them. */
  requestAccess(): Promise<Access>;
  /** Opens the place where location is switched on for the whole device. */
  openLocationSettings(): Promise<void>;

  state(): Promise<RecorderState>;
  /** The app has to be visible, access has to be granted and no recording may be unfinished. */
  start(): Promise<void>;
  pause(): Promise<void>;
  /** Goes on with a paused or interrupted recording, in a new segment. */
  resume(): Promise<void>;
  /** The id of the finished recording; nothing when it had no fix and was dropped. */
  stop(): Promise<number | null>;
}

/** One position at a time, apart from any recording. */
export interface Receiver {
  access(): Promise<Access>;
  /** Shows the system's question about the location alone, as far as it still shows it. */
  requestLocation(): Promise<Access>;
  /** Needs the precise location. Null when none arrives within about half a minute. */
  position(): Promise<{ lat: number; lon: number; accuracy: number } | null>;
}

export interface Access {
  readonly location: 'precise' | 'approximate' | 'none';
  /** False when the system no longer shows its question, so that only its settings help. */
  readonly canAskAgain: boolean;
  /** Whether the device can receive satellite positions at all. */
  readonly hasReceiver: boolean;
  /** Whether location is switched on for the whole device. */
  readonly locationOn: boolean;
  readonly notifications: boolean;
}

export interface RecorderState {
  /** `interrupted`: a recording is unfinished, but nothing is being recorded. */
  readonly status: 'idle' | 'recording' | 'paused' | 'interrupted';
  /** The unfinished recording. */
  readonly recording?: Recording;
  /** Why a running recording stores nothing at the moment. */
  readonly problem?: 'locationOff' | 'storage' | 'denied' | 'noPosition';
  /** Another page of the browser is recording, and only that one can pause or stop. */
  readonly elsewhere?: boolean;
  /**
   * How many damaged files with earlier recordings are kept on the device, if any. A recording
   * that ran when the damage was found goes on as a new one (ADR-1173).
   */
  readonly damagedFiles?: number;
  /** Recording ends when the screen turns off, and nothing keeps it on. */
  readonly screenMayTurnOff?: boolean;
}

export interface Recording {
  readonly id: number;
  /** Unix time in milliseconds, like every time here. */
  readonly startedAt: number;
  readonly endedAt?: number;
  /** It comes from a file, so nothing is known about its sampling. */
  readonly imported?: boolean;
  readonly segments: readonly RecordedSegment[];
}
export interface FinishedRecording {
  readonly id: number;
  readonly startedAt: number;
  readonly endedAt: number;
  /** Missing until `saveSummary`. */
  readonly summary?: Summary;
}

/** Calculated in TypeScript; the platform only stores it. */
export interface Summary {
  /** Tells which calculation it came from. */
  readonly version: string;
  /** Metres. */
  readonly distance: number;
  /** Whole milliseconds, pauses left out. */
  readonly duration: number;
}

/** A stretch between start, pause, resume and interruptions. */
export interface RecordedSegment {
  readonly id: number;
  /** What began it. */
  readonly cause: (typeof SEGMENT_CAUSES)[number];
  readonly startedAt: number;
  /** Missing while it runs, and when it was cut off. */
  readonly endedAt?: number;
}

/** Something that can explain a gap. Has no position, and nothing that tells one. */
export interface RecorderEvent {
  readonly id: number;
  readonly segment: number;
  /** By the clock of the device; the times of fixes come from the satellites. */
  readonly time: number;
  /** The kinds and their values are listed in ADR-1159. */
  readonly kind: string;
  readonly value: Readonly<Record<string, unknown>>;
}

/** A fix as the platform gave it: not filtered, smoothed or corrected. */
export interface Fix extends SegmentedPoint {
  readonly id: number;
  /** Metres above the WGS84 ellipsoid, not above sea level. */
  readonly altitude?: number;
  /** Metres. */
  readonly altitudeAccuracy?: number;
  /** Metres per second, measured by the receiver and not derived from positions. */
  readonly speed?: number;
  /** Metres per second. */
  readonly speedAccuracy?: number;
}
