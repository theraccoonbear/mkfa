import { KILOMETRE, MILE, REST_SPEED } from '@mkfa/core';
import type { Units } from './units';

const UNITS = {
  km: { metres: KILOMETRE, short: 'km', long: 'kilometre', perHour: 'km/h', small: 1 },
  mi: { metres: MILE, short: 'mi', long: 'mile', perHour: 'mph', small: 0.3048 },
} as const;
const HEIGHTS = {
  km: { short: 'm', long: 'metres' },
  mi: { short: 'ft', long: 'feet' },
} as const;

/** Metres in the unit that distances are shown in. */
export const unitLength = (units: Units) => UNITS[units].metres;
/** Metres in the unit that heights are shown in. */
export const heightUnit = (units: Units) => UNITS[units].small;
export const unitName = (units: Units) => UNITS[units].long;

export const formatDistance = (metres: number, units: Units, digits = 2) =>
  `${(metres / UNITS[units].metres).toFixed(digits)} ${UNITS[units].short}`;

export const spokenDistance = (metres: number, units: Units) =>
  `${(metres / UNITS[units].metres).toFixed(2)} ${UNITS[units].long}s`;

export const formatHeight = (metres: number, units: Units) =>
  `${Math.round(metres / UNITS[units].small)} ${HEIGHTS[units].short}`;

/** How far off a position may be. */
export const formatRadius = (metres: number, units: Units) =>
  metres < unitLength(units) ? formatHeight(metres, units) : formatDistance(metres, units, 1);

export const spokenHeight = (metres: number, units: Units) =>
  `${Math.round(metres / UNITS[units].small)} ${HEIGHTS[units].long}`;

export const spokenRadius = (metres: number, units: Units) =>
  metres < unitLength(units)
    ? spokenHeight(metres, units)
    : `${(metres / UNITS[units].metres).toFixed(1)} ${UNITS[units].long}s`;

/** With the thousands apart: an error of the receiver can have any speed. */
const whole = (value: number) =>
  Math.round(value)
    .toString()
    .replace(/\B(?=(\d{3})+$)/g, ',');

/** From metres per second, for what nobody measures to a tenth. */
export const formatHighSpeed = (speed: number, units: Units) =>
  `${whole((speed * 3600) / UNITS[units].metres)} ${UNITS[units].perHour}`;

export const spokenHighSpeed = (speed: number, units: Units) =>
  `${whole((speed * 3600) / UNITS[units].metres)} ${UNITS[units].long}s per hour`;

/** A multiple of standard gravity, rounded down, so that it can stand after "at least". */
export const wholeGravities = (gravities: number) => whole(Math.floor(gravities));

/** From metres per second. */
export const formatSpeed = (speed: number, units: Units) =>
  `${((speed * 3600) / UNITS[units].metres).toFixed(1)} ${UNITS[units].perHour}`;

export const spokenSpeed = (speed: number, units: Units) =>
  `${((speed * 3600) / UNITS[units].metres).toFixed(1)} ${UNITS[units].long}s per hour`;

/** Whole seconds per kilometre or mile; none at a speed that counts as rest. */
function paceSeconds(speed: number, units: Units): number | undefined {
  return speed > REST_SPEED ? Math.round(UNITS[units].metres / speed) : undefined;
}

export function formatPace(speed: number, units: Units): string | undefined {
  const seconds = paceSeconds(speed, units);
  if (seconds === undefined) return undefined;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} /${UNITS[units].short}`;
}

export function spokenPace(speed: number, units: Units): string | undefined {
  const seconds = paceSeconds(speed, units);
  if (seconds === undefined) return undefined;
  return `${spokenMinutes(seconds)} per ${UNITS[units].long}`;
}

/** With seconds, for times in which they matter. */
export function spokenMinutes(seconds: number): string {
  const whole = Math.floor(seconds);
  const minutes = Math.floor(whole / 60);
  return (
    [minutes > 0 && count(minutes, 'minute'), whole % 60 > 0 && count(whole % 60, 'second')]
      .filter((part) => part !== false)
      .join(' ') || '0 seconds'
  );
}

/** Without seconds from a minute on: for a screen reader. */
export function spokenDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  if (minutes === 0) return count(seconds, 'second');
  const hours = Math.floor(minutes / 60);
  return [hours > 0 && count(hours, 'hour'), minutes % 60 > 0 && count(minutes % 60, 'minute')]
    .filter((part) => part !== false)
    .join(' ');
}

/** With seconds as long as they matter. For the screen and a screen reader. */
export const lengthOfTime = (ms: number) =>
  ms < 3_600_000 ? spokenMinutes(Math.round(ms / 1000)) : spokenDuration(ms);

/** With the day of the week when that is not the day of `other`. */
export function timeOfDay(time: number, other = time): string {
  const date = new Date(time);
  return date.toLocaleString(undefined, {
    ...(date.toDateString() !== new Date(other).toDateString() && { weekday: 'short' }),
    hour: 'numeric',
    minute: '2-digit',
  });
}

export const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** In the language and time zone of the device. */
export const dateAndTime = (time: number) =>
  new Date(time).toLocaleString(undefined, {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
