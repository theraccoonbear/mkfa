import { requireOptionalNativeModule } from 'expo';
import type { Recorder } from './types';
import { unavailable } from './unavailable';

type Native = Omit<Recorder, 'available'>;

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
      lastFinished: () => native.lastFinished(),
      fixes: (recording, after) => native.fixes(recording, after),
    }
  : unavailable;
