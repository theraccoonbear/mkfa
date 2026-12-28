import { loadGeoid, MAX_GAP_MS, type Geoid } from '@mkfa/core';
import type { Access, Recorder, RecorderState } from '../types';
import { givesSeaLevel, toFix } from './position';
import type { Running, Store } from './store';

/** The pause before a device that gave no position is asked again. */
const RETRY_MS = 5000;
/** How long the question for the permission waits for a position after the answer. */
const FIRST_POSITION_MS = 5000;
/** The codes of GeolocationPositionError. */
const PERMISSION_DENIED = 1;
const POSITION_UNAVAILABLE = 2;

/** Exists exactly while this page records. */
interface Session extends Running {
  readonly end: () => Promise<void>;
  problem: RecorderState['problem'];
  screenMayTurnOff: boolean;
  /** When the last position came, or the segment began. */
  heard: number;
}

/**
 * The recorder of a page: it records while the page is open and visible, and
 * stores each position as it comes. A lock of the browser tells the tabs which
 * of them records; the browser takes it back when that page is gone, however it
 * went (ADR-1059). `lock` is its name.
 */
export function createBrowserRecorder(
  store: Store,
  lock: string,
  navigator: Navigator,
  document: Document,
): Recorder {
  let session: Session | undefined;
  /** Not every browser says that it has given the permission. */
  let granted = false;
  let geoid: Geoid | null | undefined = givesSeaLevel(navigator) ? null : undefined;

  /** Takes the lock and returns what gives it back; fails when another page has it. */
  const acquire = () =>
    new Promise<() => Promise<void>>((resolve, reject) => {
      const ended: Promise<unknown> = navigator.locks.request(
        lock,
        { ifAvailable: true },
        (held) =>
          new Promise<void>((free) => {
            if (!held) {
              reject(new Error('another page is recording'));
              return free();
            }
            resolve(async () => {
              free();
              await ended;
            });
          }),
      );
      ended.catch(reject);
    });

  const permission = async (): Promise<PermissionState | undefined> => {
    try {
      return (await navigator.permissions.query({ name: 'geolocation' })).state;
    } catch {
      return undefined;
    }
  };

  async function access(): Promise<Access> {
    const state = await permission();
    return {
      // The browser does not say how precise it will be; each position does.
      location: state === 'granted' || (granted && state !== 'denied') ? 'precise' : 'none',
      canAskAgain: state !== 'denied',
      hasReceiver: true,
      locationOn: true,
      notifications: true,
    };
  }

  function listen(running: Running, startedAt: number, release: () => Promise<void>) {
    let first = true;
    let watch: number | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let awake: WakeLockSentinel | undefined;

    const follow = () => {
      clearTimeout(retry);
      if (session !== current) return;
      if (watch !== undefined) navigator.geolocation.clearWatch(watch);
      watch = navigator.geolocation.watchPosition(
        (position) => {
          granted = true;
          clearTimeout(retry);
          const fix = toFix(position, Date.now(), geoid);
          // The browser may begin with a position it had before the segment. Only the first can be
          // one: if later ones look older too, the clocks of receiver and device differ.
          const old = first && fix.time < startedAt;
          first = false;
          if (old) return;
          current.heard = Date.now();
          store.add(running, fix).then(
            () => (current.problem = undefined),
            // The error is dropped: nothing about a recording belongs in a log.
            () => (current.problem = 'storage'),
          );
        },
        ({ code }) => {
          current.problem = code === PERMISSION_DENIED ? 'denied' : 'noPosition';
          clearTimeout(retry);
          if (code === POSITION_UNAVAILABLE) retry = setTimeout(follow, RETRY_MS);
        },
        { enableHighAccuracy: true, maximumAge: 0 },
      );
    };
    const stayAwake = async () => {
      try {
        const sentinel = await navigator.wakeLock.request('screen');
        if (session !== current) return void (await sentinel.release());
        awake = sentinel;
        current.screenMayTurnOff = false;
        sentinel.onrelease = () => {
          current.screenMayTurnOff = true;
        };
      } catch {
        current.screenMayTurnOff = true;
      }
    };
    /** A hidden page gets no positions and loses the lock on the screen. */
    const visible = () => {
      if (document.visibilityState !== 'visible') return;
      follow();
      void stayAwake();
    };

    const current: Session = {
      ...running,
      problem: undefined,
      screenMayTurnOff: false,
      heard: Date.now(),
      end: async () => {
        if (session === current) session = undefined;
        clearTimeout(retry);
        if (watch !== undefined) navigator.geolocation.clearWatch(watch);
        document.removeEventListener('visibilitychange', visible);
        awake?.release().catch(() => undefined);
        await release();
      },
    };
    session = current;
    document.addEventListener('visibilitychange', visible);
    follow();
    void stayAwake();
    // Asks the browser not to clear the recordings when it needs space.
    void navigator.storage?.persist?.().catch(() => undefined);
    if (geoid === null) {
      loadGeoid().then(
        (loaded) => (geoid = loaded),
        () => undefined,
      );
    }
  }

  const record = async (begin: (now: number) => Promise<Running>) => {
    const release = await acquire();
    try {
      const now = Date.now();
      listen(await begin(now), now, release);
    } catch (error) {
      await release();
      throw error;
    }
  };

  async function state(): Promise<RecorderState> {
    const current = session;
    const recording = await store.unfinished();
    if (!recording) {
      // Somebody may have cleared the data of the browser.
      if (current && session === current) await current.end();
      return { status: 'idle' };
    }
    const last = recording.segments.at(-1);
    const runs = last?.endedAt === undefined;
    if (current && runs && recording.id === current.recording && last?.id === current.segment) {
      const silent = Date.now() - current.heard > MAX_GAP_MS;
      const problem = current.problem ?? (silent ? 'noPosition' : undefined);
      return {
        status: 'recording',
        recording,
        ...(problem && { problem }),
        ...(current.screenMayTurnOff && { screenMayTurnOff: true }),
      };
    }
    if (!runs) return { status: 'paused', recording };
    const { held = [] } = await navigator.locks.query();
    return held.some(({ name }) => name === lock)
      ? { status: 'recording', recording, elsewhere: true }
      : { status: 'interrupted', recording };
  }

  return {
    available: true,
    access,
    requestAccess: () =>
      new Promise((resolve) => {
        const answer = (given: boolean) => {
          granted = given;
          resolve(access());
        };
        navigator.geolocation.getCurrentPosition(
          () => answer(true),
          // Any other error means that the browser was allowed to try.
          ({ code }) => answer(code !== PERMISSION_DENIED),
          { maximumAge: Infinity, timeout: FIRST_POSITION_MS },
        );
      }),
    openLocationSettings: () => Promise.reject(new Error('a page cannot open the settings')),
    state,
    start: () => record(store.start),
    resume: () => record(store.resume),
    async pause() {
      if (!session) throw new Error('not recording');
      const { end } = session;
      await store.pause(Date.now());
      await end();
    },
    async stop() {
      if (session) {
        const { end } = session;
        const id = await store.finish(Date.now(), false);
        await end();
        return id;
      }
      // With the lock, so that no other page resumes it meanwhile.
      const release = await acquire();
      try {
        const segments = (await store.unfinished())?.segments;
        return await store.finish(Date.now(), segments?.at(-1)?.endedAt === undefined);
      } finally {
        await release();
      }
    },
    finished: store.finished,
    find: store.find,
    fixes: store.fixes,
    events: async () => null,
    saveSummary: store.saveSummary,
    add: store.import,
    remove: store.remove,
  };
}
