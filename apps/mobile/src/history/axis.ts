/** The smallest of 1, 2 and 5 times a power of ten that gives at most `most` steps over a span. */
function niceStep(span: number, most: number): number {
  const power = 10 ** Math.floor(Math.log10(span / most));
  return power * ([1, 2, 5].find((factor) => span / (power * factor) <= most) ?? 10);
}

const multiples = (step: number, first: number, last: number) =>
  Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);

/** Round numbers from 0 up to `length`, in at most `most` steps, and the decimals they need. */
export function distanceTicks(length: number, most: number) {
  const step = niceStep(length, most);
  return {
    ticks: multiples(step, 0, Math.floor(length / step)),
    digits: Math.max(0, -Math.floor(Math.log10(step) + 1e-9)),
  };
}

/**
 * Round numbers around a range of heights, in at most `most` steps. The range is
 * widened to `least`, or the noise of a level route would look like mountains.
 */
export function heightTicks(low: number, high: number, most: number, least: number) {
  const wider = Math.max(0, least - (high - low)) / 2;
  const from = low - wider;
  const to = high + wider;
  for (let steps = most; ; steps--) {
    const step = niceStep(to - from, Math.max(1, steps));
    const ticks = multiples(step, Math.floor(from / step), Math.ceil(to / step));
    // Rounding outwards can add steps.
    if (ticks.length - 1 <= most || steps < 1) return ticks;
  }
}
