import { requireOptionalNativeModule } from 'expo';
import type { SyncedRecording } from '@mkfa/core';
import type { Receiver, Recorder, RecorderEvent } from './types';
import { unavailable } from './unavailable';

type Native = Omit<Recorder, 'available' | 'add' | 'events' | 'saveSummary'> &
  Receiver & {
    /** One list per field, over the fixes of all recordings; a missing altitude is NaN. */
    add(
      recordings: readonly SyncedRecording[],
      time: number[],
      lat: number[],
      lon: number[],
      altitude: number[],
    ): Promise<number[]>;
    /** Each value is JSON. */
    events(recording: number): Promise<(Omit<RecorderEvent, 'value'> & { value: string })[] | null>;
    readForeignText(uri: string, limit: number): Promise<string | null>;
    saveSummary(
      recording: number,
      version: string,
      distance: number,
      duration: number,
    ): Promise<void>;
  };

const native = requireOptionalNativeModule<Native>('MkfaRecorder');

export const recorder: Recorder = native
  ? {
      available: true,
      access: () => native.access(),
      requestAccess: () => native.requestAccess(),
      openLocationSettings: () => native.openLocationSettings(),
      state: () => native.state(),
      start: () => native.start(),
      pause: () => native.pause(),
      resume: () => native.resume(),
      stop: () => native.stop(),
      finished: () => native.finished(),
      find: (recording) => native.find(recording),
      fixes: (recording, after) => native.fixes(recording, after),
      events: async (recording) =>
        (await native.events(recording))?.map((event) => ({
          ...event,
          value: JSON.parse(event.value) as RecorderEvent['value'],
        })) ?? null,
      saveSummary: (recording, { version, distance, duration }) =>
        native.saveSummary(recording, version, distance, duration),
      add: (recordings) => {
        const fixes = recordings.flatMap((recording) => recording.fixes);
        return native.add(
          recordings.map(({ startedAt, endedAt, segments }) => ({ startedAt, endedAt, segments })),
          fixes.map(({ time }) => time),
          fixes.map(({ lat }) => lat),
          fixes.map(({ lon }) => lon),
          fixes.map(({ altitude = NaN }) => altitude),
        );
      },
      remove: (recording) => native.remove(recording),
    }
  : unavailable;

export const receiver: Receiver | undefined = native
  ? {
      access: () => native.access(),
      requestLocation: () => native.requestLocation(),
      position: () => native.position(),
    }
  : undefined;

/**
 * The text of a content URI that another app offers, or null when it has more
 * than `limit` bytes. Only Android has them.
 */
export const readForeignText = native?.readForeignText
  ? (uri: string, limit: number) => native.readForeignText(uri, limit)
  : undefined;
