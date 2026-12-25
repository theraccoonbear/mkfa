import type { SegmentedFix } from '@mkfa/core';
import type { Recording } from '../../modules/recorder';

/** A made-up recording, whose summary names the calculation: see summaryVersion. */
export const PROBE: Recording = {
  id: 0,
  startedAt: 0,
  endedAt: 1_600_000,
  segments: [
    { id: 1, cause: 'START', startedAt: 0, endedAt: 1_000_000 },
    { id: 2, cause: 'RESUME', startedAt: 1_004_000 },
    { id: 3, cause: 'RESUME', startedAt: 1_300_000 },
  ],
};

/** Metres per second until a second: walks, a rest, a run with a sprint in it. */
const SPEEDS = [
  [400, 1.4],
  [520, 0],
  [700, 1.2],
  [1000, 2.6],
  [1100, 3.2],
  [1115, 5],
  [1600, 1.5],
] as const;

/**
 * Its fixes: walks with errors of any size, so that many of them are close to
 * what the judgement still accepts, and a change of its limits shows in the
 * distance. Among them are a short pause, an interruption, a gap that is just
 * bridged and one that is not, a repeated time, an invalid position, a wrong
 * time and a clock that was set back.
 */
export function probeFixes(): SegmentedFix[] {
  const fixes: SegmentedFix[] = [];
  let state = 1;
  /** From 0 to 1: Lehmer's generator, the same on every device. */
  const chance = () => (state = (state * 48_271) % 2_147_483_647) / 2_147_483_647;
  let metres = 0;
  let aside = 0;
  let left = 0;
  let before = 0;
  for (let second = 0; second < 1600;) {
    const speed = SPEEDS.find(([until]) => second < until)?.[1] ?? 0;
    metres += speed * (second - before);
    before = second;
    // Each error lasts for some fixes, and most are small.
    if (left-- <= 0) {
      left = chance() * 8;
      aside = chance() < 0.5 ? 0 : 60 * chance() ** 3 * (chance() < 0.5 ? -1 : 1);
    }
    const at = fixes.length;
    const shift = at === 30 ? -1 : at === 60 ? 4000 : second >= 1450 ? -60 : 0;
    fixes.push({
      segment: second < 1000 ? 1 : second < 1300 ? 2 : 3,
      time: (second + shift) * 1000,
      lat: at === 45 ? 91 : 43.41 + (metres + 3 * chance()) / 111_200,
      lon: -89.74 + (aside + 3 * chance()) / 80_800,
    });
    second += at === 80 ? 15 : at === 100 ? 16 : chance() < 0.7 ? 1 : Math.ceil(chance() * 12);
  }
  return fixes;
}
