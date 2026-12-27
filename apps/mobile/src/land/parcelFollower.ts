import { distance, type LatLon } from '@mkfa/core';
import { boundaryFrom, type Outline } from '@mkfa/core/land';

/** What the parcel services said about a place. */
export interface Parcels {
  /** `offline`: no service could be reached. */
  readonly status: 'parcel' | 'none' | 'failed' | 'offline';
  readonly names: readonly string[];
  /** The service holds an owner's name back: a parcel without names is then not "owner not known". */
  readonly withheld?: boolean;
  /** Several where parcels lie on top of each other; none where the service gave none. */
  readonly outlines: readonly Outline[];
}

export type Here =
  /** `rough`: the position is too rough to ask about. */
  | { readonly status: 'rough' | 'asking' }
  /** `metres` to the nearest boundary, where there is an outline. */
  | (Parcels & { readonly metres: number | undefined });

export interface Fix extends LatLon {
  readonly accuracy?: number | undefined;
}

type Known = Parcels & { readonly at: LatLon };

/** Between two requests, whatever the fixes do. */
export const PAUSE_MS = 15_000;
/** How far an answer without an outline reaches. */
const BLIND_M = 50;
/** From here on a position does not tell the parcel. */
const ROUGH_M = 100;
const MAX_KNOWN = 50;

/**
 * Knows the parcels that have been visited, and asks for the one at a fix only when the fix is
 * outside all of them, outside the current one by more than its accuracy.
 */
export class ParcelFollower {
  readonly #ask: (place: LatLon) => Promise<Parcels>;
  readonly #answered: () => void;
  #known: readonly Known[] = [];
  #current: Known | undefined;
  #asking = false;
  #askedAt = -Infinity;

  /** `answered` is called when an answer has come, so that `at` can be called again. */
  constructor(ask: (place: LatLon) => Promise<Parcels>, answered: () => void) {
    this.#ask = ask;
    this.#answered = answered;
  }

  at(fix: Fix, now: number): Here {
    const accuracy = fix.accuracy ?? 0;
    if (accuracy > ROUGH_M) return { status: 'rough' };
    this.#current = this.#choose(fix, accuracy);
    if (this.#current) return { ...this.#current, metres: toBoundary(this.#current, fix) };
    if (!this.#asking && now - this.#askedAt >= PAUSE_MS) void this.#request(fix, now);
    return { status: 'asking' };
  }

  #choose(fix: Fix, accuracy: number): Known | undefined {
    const current = this.#current;
    if (current && current.outlines.length > 0 && outsideBy(current, fix) <= accuracy) {
      return current;
    }
    const inside = this.#known.find(
      (known) => known.outlines.length > 0 && outsideBy(known, fix) === 0,
    );
    if (inside) return inside;
    return [...(current ? [current] : []), ...this.#known].find(
      ({ outlines, at }) => outlines.length === 0 && distance(at, fix) < BLIND_M,
    );
  }

  async #request({ lat, lon }: Fix, now: number): Promise<void> {
    this.#asking = true;
    this.#askedAt = now;
    const answer = await this.#ask({ lat, lon });
    this.#asking = false;
    const known = { ...answer, at: { lat, lon } };
    this.#current = known;
    // A failure holds only until one has moved on, not for the way back.
    if (answer.status !== 'failed' && answer.status !== 'offline')
      this.#known = [known, ...this.#known].slice(0, MAX_KNOWN);
    this.#answered();
  }
}

const least = (values: readonly number[]) => values.reduce((a, b) => Math.min(a, b), Infinity);

const outsideBy = ({ outlines }: Known, fix: Fix) =>
  least(
    outlines.map((outline) => {
      const { inside, metres } = boundaryFrom(fix, outline);
      return inside ? 0 : metres;
    }),
  );

const toBoundary = ({ outlines }: Known, fix: Fix) =>
  outlines.length === 0
    ? undefined
    : least(outlines.map((outline) => boundaryFrom(fix, outline).metres));
