import { requireOptionalNativeModule } from 'expo';
import type { Recorder } from './types';
import { unavailable } from './unavailable';

type Native = Omit<Recorder, 'available' | 'saveSummary'> & {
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
      saveSummary: (recording, { version, distance, duration }) =>
        native.saveSummary(recording, version, distance, duration),
      remove: (recording) => native.remove(recording),
    }
  : unavailable;
