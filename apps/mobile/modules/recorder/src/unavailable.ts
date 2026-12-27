import type { Recorder } from './types';

const fail = () => Promise.reject(new Error('recording is not available on this platform'));

/** Stands in where there is no native recorder. */
export const unavailable: Recorder = {
  available: false,
  access: fail,
  requestAccess: fail,
  openLocationSettings: fail,
  state: fail,
  start: fail,
  pause: fail,
  resume: fail,
  stop: fail,
  finished: fail,
  find: fail,
  fixes: fail,
  events: fail,
  saveSummary: fail,
  add: fail,
  remove: fail,
};
