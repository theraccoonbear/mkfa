/** The text without padding; absent when nothing is left or when it only says that there is no value. */
export function text(value: unknown, noValue?: RegExp): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().replace(/\s+/g, ' ');
  return trimmed === '' || noValue?.test(trimmed) ? undefined : trimmed;
}

/**
 * Whole values with which a source says only that it does not know the owner, as found in the
 * data (#154). Never a part of a value: a person's or a company's name can contain the same word.
 */
export const UNKNOWN_OWNER =
  /^(unknown|unknown owner|owner unknown|unknown ownership|unknown unknown|unknown owner untilresearched|no owner name|unknown, no patent of record|unknown heirs \| see notes)$/i;

/** YYYY, YYYY-MM or YYYY-MM-DD; absent unless it is a real date. */
export function isoDate(year: string, month?: string, day?: string): string | undefined {
  const date = [year, month?.padStart(2, '0'), day?.padStart(2, '0')].filter(Boolean).join('-');
  const parsed = new Date(date);
  const real = !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date);
  return real ? date : undefined;
}

/** The UTC day of a time in milliseconds, as ArcGIS sends dates; absent unless it is one. */
export function dayOf(value: unknown): string | undefined {
  const date = new Date(typeof value === 'number' ? value : NaN);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString().slice(0, 10);
}

type Present<T> = { [K in keyof T]: Exclude<T[K], undefined> };

/** The object without its undefined fields, or undefined when none is left. */
export function present<T extends object>(fields: T): Partial<Present<T>> | undefined {
  const entries = Object.entries(fields).filter(([, value]) => value !== undefined);
  return entries.length > 0 ? (Object.fromEntries(entries) as Partial<Present<T>>) : undefined;
}
