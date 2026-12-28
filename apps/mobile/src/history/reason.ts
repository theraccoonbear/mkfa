import type { Break } from '@mkfa/core';
import type { RecorderEvent } from '../../modules/recorder';
import { timeOfDay } from '../format';

export const NOT_KNOWN = 'The reason is not known.';
/** What there is to say about the reason of a gap. */
export interface Reason {
  readonly text: string;
  /** Positions did arrive, so the title must not say that none did. */
  readonly notSaved?: boolean;
}

/** Fewer do not give a full position: https://www.faa.gov/about/office_org/headquarters_offices/ato/service_units/techops/navservices/gnss/gps/howitworks */
const ENOUGH_SATELLITES = 4;
/** A report from later than that, or older, does not tell about the start of a gap. */
const AT_THE_START_MS = 10_000;
/** The clocks of the phone and of the satellites may be that far apart. */
const CLOCKS_MS = 5000;

/** The names of ADR-1159 for why a process ended, where Android's reference is clear about it. */
const ENDINGS: Readonly<Record<string, string>> = {
  lowMemory: 'Android ended the app because memory was short.',
  crash: 'The app crashed.',
  crashNative: 'The app crashed.',
  anr: 'Android ended the app because it did not respond.',
  excessiveResourceUsage: 'Android ended the app because it used too much of the phone.',
  permissionChange: 'Android ended the app because one of its permissions was changed.',
  // Android 13 and older give this for an update too.
  userRequested: 'The app was stopped, for example with “Force stop” in the settings, or updated.',
  packageUpdated: 'The app was updated.',
};

/** What battery saver does to location while the screen is off, by the names of ADR-1159. */
const SAVING: Readonly<Record<string, string>> = {
  gpsDisabledWhenScreenOff: 'switches GPS off',
  allDisabledWhenScreenOff: 'switches location off',
  throttleRequestsWhenScreenOff: 'gives positions less often',
};

const record = (value: unknown) =>
  typeof value === 'object' && value !== null ? (value as Readonly<Record<string, unknown>>) : {};
const number = (value: unknown) => (typeof value === 'number' ? value : NaN);

/**
 * Says what the recorder noted (ADR-1160): facts only, and that the reason is not known where
 * there are none. `events` is null for recordings that have none.
 */
export function reasonOf(gap: Break, events: readonly RecorderEvent[] | null): Reason {
  const noted = (events ?? []).filter(({ segment }) => segment === gap.segment);
  const text = gap.kind === 'interruption' ? ending(noted) : (cause(gap, noted) ?? undefined);
  if (text !== undefined) return { text };
  if (gap.kind === 'gap' && isNotSaved(gap, noted)) {
    return { text: 'Positions arrived, but the phone could not save them.', notSaved: true };
  }
  return { text: NOT_KNOWN };
}

const ending = (noted: readonly RecorderEvent[]) => {
  const reason = noted.find(({ kind }) => kind === 'processEnded')?.value['reason'];
  return typeof reason === 'string' && Object.hasOwn(ENDINGS, reason) ? ENDINGS[reason] : undefined;
};

function cause(gap: Break, noted: readonly RecorderEvent[]): string | undefined {
  // The recorder names the last position before a gap, so no clocks have to be compared.
  const about = (wanted: string) =>
    noted.find(({ kind, value }) => kind === wanted && value['lastFix'] === gap.from);
  const start = about('noFix');
  const end = about('fixesBack');
  const seen = start ?? end;
  if (!seen) return undefined;
  const since = seen.time - number(seen.value['length']);
  const until = end?.time ?? since + (gap.to - gap.from);
  const during = noted.filter(({ time }) => time >= since && time <= until);

  const off = during.find(({ kind }) => kind === 'locationOff');
  if (off) {
    const on = during.findLast(({ kind, id }) => kind === 'locationOn' && id > off.id);
    const again = on ? ` and on again at ${timeOfDay(on.time, gap.from)}` : '';
    return `Location was switched off at ${timeOfDay(off.time, gap.from)}${again}.`;
  }
  const states = during.map(({ kind, value }) => record(kind === 'power' ? value : value['power']));
  for (const { powerSave, screenOn, locationMode } of states) {
    const saving = typeof locationMode === 'string' ? SAVING[locationMode] : undefined;
    if (powerSave === true && screenOn === false && saving) {
      return `Battery saver was on, which ${saving} while the screen is off, and the screen was off.`;
    }
  }
  if (during.some(({ kind }) => kind === 'receiverStopped')) {
    return 'The satellite receiver was stopped. Why is not known.';
  }
  return start && fewSatellites(start.value);
}

function fewSatellites({ length, satellites }: RecorderEvent['value']): string | undefined {
  const { used, age } = record(satellites);
  // Compared this way round, NaN is never enough.
  const isAtStart = number(length) <= AT_THE_START_MS && number(age) <= AT_THE_START_MS;
  if (!isAtStart || !(number(used) < ENOUGH_SATELLITES)) return undefined;
  const few =
    used === 0 ? 'No satellite was in use' : `Few satellites were in use (${number(used)})`;
  return `${few} at the start, and a full position needs ${ENOUGH_SATELLITES}. Why is not known.`;
}

/** Such positions leave no gap for the recorder, so there is only the time to go by. */
function isNotSaved({ from, to }: Break, noted: readonly RecorderEvent[]): boolean {
  const failed = noted.find(
    ({ kind, time }) => kind === 'storageFailed' && time >= from - CLOCKS_MS && time < to,
  );
  const works = noted.find(({ kind, id }) => kind === 'storageWorks' && failed && id > failed.id);
  return works !== undefined && works.time <= to + CLOCKS_MS && number(works.value['lost']) > 0;
}
