/**
 * Results in memory, also those still on their way, so that equal requests share
 * one. Failures are not kept.
 */
export class ExpiringCache<T> {
  readonly #entries = new Map<string, { until: number; result: Promise<T> }>();
  readonly #ms: number;
  readonly #size: number;
  readonly #now: () => number;

  constructor(ms: number, size: number, now: () => number = Date.now) {
    this.#ms = ms;
    this.#size = size;
    this.#now = now;
  }

  get(key: string, ask: () => Promise<T>, keep: (value: T) => boolean = () => true): Promise<T> {
    this.#expire();
    const found = this.#entries.get(key);
    if (found) return found.result;

    for (const oldest of this.#entries.keys()) {
      if (this.#entries.size < this.#size) break;
      this.#entries.delete(oldest);
    }
    const entry = { until: this.#now() + this.#ms, result: ask() };
    this.#entries.set(key, entry);
    const forget = () => {
      if (this.#entries.get(key) === entry) this.#entries.delete(key);
    };
    entry.result.then((value) => {
      if (!keep(value)) forget();
    }, forget);
    return entry.result;
  }

  /** All live equally long, so they expire in the order in which they were added. */
  #expire(): void {
    for (const [key, { until }] of this.#entries) {
      if (until > this.#now()) break;
      this.#entries.delete(key);
    }
  }
}
