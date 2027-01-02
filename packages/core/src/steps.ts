/**
 * Long work in small steps, each of a few milliseconds on a phone, with the result at the end. Who
 * runs it can let something else happen in between.
 */
export type Steps<T> = Generator<void, T, void>;

/** All steps at once. */
export function finish<T>(steps: Steps<T>): T {
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}
