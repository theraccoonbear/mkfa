/** The smallest of 1, 2 and 5 times a power of ten of which at most `most` fit into a span. */
function niceStep(span: number, most: number): number {
  const power = 10 ** Math.floor(Math.log10(span / most));
  return power * ([1, 2, 5].find((factor) => Math.floor(span / (power * factor)) <= most) ?? 10);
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
 * Round numbers around a range of heights, in at most `most` steps but no less
 * than two, which a range around a round number needs. The range is widened to
 * `least`, or the noise of a level route would look like mountains.
 */
export function heightTicks(low: number, high: number, most: number, least: number) {
  const wider = Math.max(0, least - (high - low)) / 2;
  const from = low - wider;
  const to = high + wider;
  for (let span = to - from; ; span *= 1.5) {
    const step = niceStep(span, most);
    const ticks = multiples(step, Math.floor(from / step), Math.ceil(to / step));
    // Rounding outwards adds steps, sometimes too many: then with larger ones.
    if (ticks.length - 1 <= Math.max(2, most)) return ticks;
  }
}
