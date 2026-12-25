import type { ImportedRecording, SEGMENT_CAUSES } from '@mkfa/core';
import type { Fix, FinishedRecording, RecordedSegment, Recording, Summary } from '../types';

/** Changes the schema from version N to N + 1. Append only, as in RecordingStore.kt. */
const MIGRATIONS: readonly ((db: IDBDatabase) => void)[] = [
  (db) => {
    const recordings = db.createObjectStore('recording', { keyPath: 'id', autoIncrement: true });
    // Only the unfinished recording has the field, so there is never a second one.
    recordings.createIndex('unfinished', 'unfinished', { unique: true });
    // Under the key [recording, id].
    db.createObjectStore('fix');
  },
];

const FIXES_PER_READ = 2000;

type Cause = (typeof SEGMENT_CAUSES)[number];

interface StoredRecording {
  readonly id: number;
  readonly startedAt: number;
  readonly endedAt?: number;
  readonly unfinished?: 1;
  readonly segments: readonly (RecordedSegment & { readonly cause: Cause })[];
  readonly summary?: Summary;
}

export type BrowserFix = Omit<Fix, 'id' | 'segment'>;

/** A segment that is being recorded. */
export interface Running {
  readonly recording: number;
  readonly segment: number;
}

const result = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const committed = (transaction: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('not stored'));
  });

/** All fixes of a recording after the one with this id. */
const after = (recording: number, id: number) =>
  IDBKeyRange.bound([recording, id], [recording, Infinity], true);

const toRecording = ({ id, startedAt, endedAt, segments }: StoredRecording): Recording => ({
  id,
  startedAt,
  ...(endedAt !== undefined && { endedAt }),
  ...(segments[0]?.cause === 'IMPORT' && { imported: true }),
  segments,
});

/** The recordings in this browser: RecordingStore.kt with IndexedDB in the place of SQLite. */
export function createStore(factory: IDBFactory, name: string) {
  let opened: Promise<IDBDatabase> | undefined;

  const open = () => {
    opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = factory.open(name, MIGRATIONS.length);
      request.onupgradeneeded = ({ oldVersion }) =>
        MIGRATIONS.slice(oldVersion).forEach((migrate) => migrate(request.result));
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        // Another tab has a newer version of the page.
        db.onversionchange = () => {
          db.close();
          opened = undefined;
        };
        db.onclose = () => {
          opened = undefined;
        };
        resolve(db);
      };
    }).catch((error: unknown) => {
      opened = undefined;
      throw error;
    });
    return opened;
  };

  /** Runs `block` in one transaction: all of it is stored, or nothing. */
  async function run<T>(
    mode: IDBTransactionMode,
    block: (recordings: IDBObjectStore, fixes: IDBObjectStore) => Promise<T>,
  ): Promise<T> {
    // Each fix reaches the disk, so that an empty battery costs no more than a crash.
    const transaction = (await open()).transaction(['recording', 'fix'], mode, {
      durability: 'strict',
    });
    const commit = committed(transaction);
    try {
      const value = await block(
        transaction.objectStore('recording'),
        transaction.objectStore('fix'),
      );
      await commit;
      return value;
    } catch (error) {
      commit.catch(() => undefined);
      try {
        transaction.abort();
      } catch {
        // It has ended already.
      }
      throw error;
    }
  }

  const unfinishedOf = async (recordings: IDBObjectStore): Promise<StoredRecording | undefined> =>
    result(recordings.index('unfinished').get(1));

  async function theUnfinished(recordings: IDBObjectStore): Promise<StoredRecording> {
    const recording = await unfinishedOf(recordings);
    if (!recording) throw new Error('no unfinished recording');
    return recording;
  }

  const endLast = (segments: StoredRecording['segments'], now: number) =>
    segments.map((segment, i) =>
      i === segments.length - 1 && segment.endedAt === undefined
        ? { ...segment, endedAt: now }
        : segment,
    );

  return {
    /** Fails when a recording is unfinished. */
    start: (now: number): Promise<Running> =>
      run('readwrite', async (recordings) => {
        const segments = [{ id: 1, cause: 'START', startedAt: now }];
        const id = await result(recordings.add({ startedAt: now, unfinished: 1, segments }));
        return { recording: Number(id), segment: 1 };
      }),

    /** A new segment of the unfinished recording. */
    resume: (now: number): Promise<Running> =>
      run('readwrite', async (recordings) => {
        const recording = await theUnfinished(recordings);
        const id = recording.segments.length + 1;
        const segments = [...recording.segments, { id, cause: 'RESUME', startedAt: now }];
        await result(recordings.put({ ...recording, segments }));
        return { recording: recording.id, segment: id };
      }),

    pause: (now: number): Promise<void> =>
      run('readwrite', async (recordings) => {
        const recording = await theUnfinished(recordings);
        const segments = endLast(recording.segments, now);
        await result(recordings.put({ ...recording, segments }));
      }),

    /**
     * Finishes the recording. One that was cut off ends with its last fix, not
     * now, and one without a single fix is removed. Returns its id if it is kept.
     */
    finish: (now: number, cutOff: boolean): Promise<number | null> =>
      run('readwrite', async (recordings, fixes) => {
        const { id, startedAt, segments } = await theUnfinished(recordings);
        let last = -Infinity;
        for (let from = 0; ;) {
          const page: Fix[] = await result(
            fixes.getAll(after(id, from), cutOff ? FIXES_PER_READ : 1),
          );
          for (const { time } of page) last = Math.max(last, time);
          from = page.at(-1)?.id ?? 0;
          if (page.length === 0 || !cutOff) break;
        }
        if (last === -Infinity) {
          await result(recordings.delete(id));
          return null;
        }
        await result(
          recordings.put({
            id,
            startedAt,
            segments: cutOff ? segments : endLast(segments, now),
            endedAt: cutOff ? last : now,
          }),
        );
        return id;
      }),

    /** Stores one fix, unless the segment has ended in the meantime. Fails without its recording. */
    add: ({ recording, segment }: Running, fix: BrowserFix): Promise<void> =>
      run('readwrite', async (recordings, fixes) => {
        const { segments }: StoredRecording = await theUnfinished(recordings);
        const last = segments.at(-1);
        if (last?.id !== segment || last.endedAt !== undefined) return;
        const before = await result(fixes.openKeyCursor(after(recording, 0), 'prev'));
        const id = before ? (before.primaryKey as [number, number])[1] + 1 : 1;
        await result(fixes.add({ ...fix, id, segment } satisfies Fix, [recording, id]));
      }),

    /** Adds finished recordings, all of them or none. The fixes of a running one wait meanwhile. */
    import: (added: readonly ImportedRecording[]): Promise<number[]> =>
      run('readwrite', async (recordings, fixes) => {
        const ids: number[] = [];
        for (const { startedAt, endedAt, segments, fixes: points } of added) {
          const id = Number(
            await result(
              recordings.add({
                startedAt,
                endedAt,
                segments: segments.map((segment, i) => ({
                  id: i + 1,
                  cause: 'IMPORT',
                  startedAt: segment.startedAt,
                  endedAt: segment.endedAt ?? endedAt,
                })),
              }),
            ),
          );
          let next = 0;
          segments.forEach((segment, i) => {
            for (const { time, lat, lon, altitude } of points.slice(next, next + segment.fixes)) {
              // Not awaited one by one: the first that fails undoes the transaction.
              fixes.add(
                {
                  id: ++next,
                  segment: i + 1,
                  time,
                  lat,
                  lon,
                  ...(altitude !== undefined && { altitude }),
                } satisfies Fix,
                [id, next],
              );
            }
          });
          ids.push(id);
        }
        return ids;
      }),

    unfinished: (): Promise<Recording | undefined> =>
      run('readonly', async (recordings) => {
        const recording = await unfinishedOf(recordings);
        return recording && toRecording(recording);
      }),

    find: (id: number): Promise<Recording | null> =>
      run('readonly', async (recordings) => {
        const recording: StoredRecording | undefined = await result(recordings.get(id));
        return recording ? toRecording(recording) : null;
      }),

    /** The finished recordings, newest first. Reads no fixes. */
    finished: (): Promise<FinishedRecording[]> =>
      run('readonly', async (recordings) => {
        const all: StoredRecording[] = await result(recordings.getAll());
        return all
          .flatMap(({ id, startedAt, endedAt, summary }) =>
            endedAt === undefined ? [] : [{ id, startedAt, endedAt, ...(summary && { summary }) }],
          )
          .sort((a, b) => b.startedAt - a.startedAt || b.id - a.id);
      }),

    /** The fixes of a recording in the order they came, after the fix with this id. */
    fixes: (recording: number, id: number): Promise<Fix[]> =>
      run('readonly', async (_, fixes) =>
        result(fixes.getAll(after(recording, id), FIXES_PER_READ)),
      ),

    /** Does nothing for a recording that has been removed in the meantime or is unfinished. */
    saveSummary: (id: number, summary: Summary): Promise<void> =>
      run('readwrite', async (recordings) => {
        const recording: StoredRecording | undefined = await result(recordings.get(id));
        if (recording?.endedAt === undefined) return;
        await result(recordings.put({ ...recording, summary }));
      }),

    /** Removes a recording with its fixes. Fails when it is unfinished. */
    remove: (id: number): Promise<void> =>
      run('readwrite', async (recordings, fixes) => {
        const recording: StoredRecording | undefined = await result(recordings.get(id));
        if (recording?.unfinished) throw new Error('the recording is unfinished');
        await result(fixes.delete(after(id, 0)));
        await result(recordings.delete(id));
      }),
  };
}

export type Store = ReturnType<typeof createStore>;
