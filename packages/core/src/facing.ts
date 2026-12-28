/** Which way a phone faces, from its compass, and how well that is known (ADR-1165). */

const RAD = Math.PI / 180;

export interface CompassReading {
  /** Milliseconds, by any clock that only goes forward. */
  readonly time: number;
  /** The quaternion that turns the axes of the phone into east, magnetic north and up. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
  /** The phone's own estimate of the error of its heading, in radians. None is zero or less. */
  readonly accuracy: number;
  /** Of the magnetometer, from 0 for unreliable to 3 for high. */
  readonly status: number;
  /** Of the magnetic field that is measured, in microtesla. */
  readonly strength: number;
  /** How far the picture is turned against the phone, in degrees: 90 with its right side up. */
  readonly screen: number;
}

/** The magnetic field of the earth at a place. */
export interface MagneticField {
  /** Degrees from true north to magnetic north, positive to the east. */
  readonly declination: number;
  /** Microtesla. */
  readonly horizontal: number;
  readonly total: number;
}

export type Facing =
  | {
      readonly state: 'known';
      /** Degrees from true north, clockwise. */
      readonly bearing: number;
      /** How wide a cone has to be to show the error, in degrees. */
      readonly width: number;
    }
  /** The compass cannot be trusted. */
  | { readonly state: 'unreliable' }
  /** The phone is held so that it faces no way, such as with its screen down. */
  | { readonly state: 'unclear' };

/** The widths of the cone. Beyond half of the last one there is none. */
const WIDTHS = [30, 60, 90] as const;
/** How much better than a limit an error has to be to come back below it. */
const MARGIN = 3;
/** The error that is assumed where the phone gives none, for a status of 2 and 3. */
const ASSUMED = { medium: 45, high: 30 } as const;
/** The least change of the bearing that counts. */
const STEP = 3;
/** Milliseconds in which the smoothed values come most of the way to new ones. */
const SMOOTHING = 300;
/** Older values than this, in milliseconds, are not smoothed with. */
const FORGOTTEN = 1000;
/** The tilt of the screen up to which its top edge says where it faces, and from which its back. */
const [FLAT, UPRIGHT] = [45, 70];
/** The least length of the direction on the ground. */
const LEAST = 0.35;

/** East and magnetic north, not of length one; undefined where the phone faces no way. */
export function directionOf({ x, y, z, w, screen }: CompassReading) {
  // The axes of the phone in the world: to the right, up along the screen, and out of it.
  const right = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w)] as const;
  const top = [2 * (x * y - z * w), 1 - 2 * (x * x + z * z)] as const;
  const out = [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)] as const;
  const [cos, sin] = [Math.cos(screen * RAD), Math.sin(screen * RAD)];
  const tilt = Math.acos(Math.max(-1, Math.min(1, out[2]))) / RAD;
  const back = Math.max(0, Math.min(1, (tilt - FLAT) / (UPRIGHT - FLAT)));
  const along = (i: 0 | 1) => (cos * top[i] + sin * right[i]) * (1 - back) - out[i] * back;
  const [east, north] = [along(0), along(1)];
  return Math.hypot(east, north) < LEAST ? undefined : { east, north };
}

/**
 * The error of the heading in degrees, or undefined where the compass is not to be trusted. A field
 * that is stronger or weaker than that of the earth has another one in it, at least as strong as
 * the difference, and that can turn the needle by as much as is calculated here.
 */
export function errorOf(
  { accuracy, status }: CompassReading,
  strength: number,
  field: MagneticField,
): number | undefined {
  if (!(status >= 2)) return undefined;
  const disturbed = Math.abs(strength - field.total) / field.horizontal;
  if (!(disturbed < 1)) return undefined;
  const given = accuracy > 0 ? accuracy / RAD : status >= 3 ? ASSUMED.high : ASSUMED.medium;
  return Math.max(given, Math.asin(disturbed) / RAD);
}

/** From one bearing to another, from -180 to 180. */
const between = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;

/** Follows the compass. Returns the same object while there is nothing new to show. */
export class FacingFollower {
  #time = -Infinity;
  #east = 0;
  #north = 0;
  #strength = 0;
  #shown: Facing | undefined;

  next(reading: CompassReading, field: MagneticField): Facing {
    const passed = reading.time - this.#time;
    const fresh = !(passed >= 0 && passed < FORGOTTEN);
    const share = fresh ? 1 : 1 - Math.exp(-passed / SMOOTHING);
    this.#time = reading.time;
    this.#strength += share * (reading.strength - this.#strength);
    const direction = directionOf(reading);
    if (direction) {
      // As a vector, so that 359 and 0 degrees meet.
      const turned = this.#shown?.state === 'unclear' ? 1 : share;
      this.#east += turned * (direction.east - this.#east);
      this.#north += turned * (direction.north - this.#north);
    }
    const width = this.#width(errorOf(reading, this.#strength, field));
    return (this.#shown = this.#same(
      width === undefined
        ? { state: 'unreliable' }
        : !direction
          ? { state: 'unclear' }
          : { state: 'known', bearing: this.#bearing(field), width },
    ));
  }

  #width(error: number | undefined): number | undefined {
    if (error === undefined) return undefined;
    const before = this.#shown;
    const now =
      before?.state === 'known' ? before.width : before?.state === 'unreliable' ? Infinity : 0;
    return WIDTHS.find((width) => error <= width / 2 - (width < now ? MARGIN : 0));
  }

  #bearing({ declination }: MagneticField): number {
    const bearing = Math.atan2(this.#east, this.#north) / RAD + declination;
    return ((bearing % 360) + 360) % 360;
  }

  #same(next: Facing): Facing {
    const before = this.#shown;
    if (before?.state !== next.state) return next;
    if (before.state !== 'known' || next.state !== 'known') return before;
    const near = Math.abs(between(before.bearing, next.bearing)) < STEP;
    return near && before.width === next.width ? before : next;
  }
}

const POINTS = [
  'north',
  'north-east',
  'east',
  'south-east',
  'south',
  'south-west',
  'west',
  'north-west',
] as const;

/** The nearest of the eight points of the compass. */
export const compassPoint = (bearing: number): (typeof POINTS)[number] =>
  POINTS[((Math.round(bearing / 45) % 8) + 8) % 8] ?? 'north';
