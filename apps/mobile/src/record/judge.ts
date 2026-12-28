import type { JudgedPart, Run, SegmentedFix, SegmentedPoint } from '@mkfa/core';
import { takeTurns } from '../turns';

/** Fixes judged in one go: about 10 ms on a phone, more when nothing in them makes sense. */
const STEP = 50;

/** As `route.add`, without holding up the interface. All of them are added, whatever happens. */
export async function addInTurns<F extends SegmentedFix>(
  route: { add(fixes: Iterable<F>): JudgedPart },
  fixes: readonly F[],
): Promise<JudgedPart> {
  const points: SegmentedPoint[] = [];
  const leftOut: SegmentedFix[] = [];
  const moved: SegmentedFix[] = [];
  const runs: Run[] = [];
  const turn = takeTurns();
  for (let from = 0; from < fixes.length; from += STEP) {
    const part = route.add(fixes.slice(from, from + STEP));
    points.push(...part.points);
    leftOut.push(...part.leftOut);
    moved.push(...part.moved);
    runs.push(...part.runs);
    await turn();
  }
  return { points, leftOut, moved, runs };
}
