# ADR-1168: A recording that was not made on foot is shown as recorded, without KFA

- **Status:** Accepted; step 1 of #168, whole recordings
- **Date:** 2026-12-27

## Context

KFA (ADR-1166) judges fixes for travel on foot, at most 12 mph. ADR-1074 accepts that a ride is cut to pieces. In fact hardly a piece remains: of a drive the screen showed one point, a distance of 0, and a sentence that there was no position for its whole duration, although all positions had arrived (#168).

A recording of a drive has to be told from a walk with bad reception. The positions alone cannot do it: the fixes of a receiver that slides away agree with each other (ADR-1074).

## Decision

This replaces what ADR-1074 says about rides, for whole recordings. Its limit to foot travel stays, and so does the judgement itself: the measured speed only decides whether KFA applies.

**Detection** (`packages/core/src/travel.ts`). `TravelFinder` reads the received fixes as they come and gives the fast stretches, and whether anything on foot remains.

- A fix is **fast** when two speeds are above 6 m/s (13.4 mph), both over the 60 s around it: the straight distance over the time, and the median of the speeds that the receiver measured. At least 40% of the fixes there need a measured speed. The limit lies above the [marathon world record](https://en.wikipedia.org/wiki/Marathon_world_record_progression), 13.2 mph, and just below where KFA gives way.
- A **fast stretch** has at least 2 minutes of fast fixes. Up to 5 slower minutes between fast ones belong to it, such as a traffic light. A gap counts as fast when the fixes on both sides are.
- A recording is **not made on foot** when it has one fast stretch and less than 5 minutes before it and after it. A pause adds no time.
- **Without any measured speed**, as in a GPX file, 10 minutes have to be fast without a break, and the way must not turn back by more than 120 degrees at any fix. #168 asks for 10 minutes and for neighbours that agree; that they are unbroken is added here, since slides that follow each other would pass otherwise.
- **In doubt KFA applies as before.** That includes a recording with a part on foot, which waits for step 2 of #168. The stretches are already found for it.

**What is shown.** The line as received, its distance, the duration, the average, and the highest measured speed, as the median over 10 s so that a single wrong one does not count. The numbers are labelled as recorded and not cleaned up. There is no pace, moving time, climb, profile or splits, and the heights of the ground are not asked for. Only time in which fixes are more than 15 s apart (ADR-1005) is called time without a position. The list has the received distance.

**The card** comes before the numbers. Above 45 mph for 2 minutes without a break it has a playful sentence, then a plain one that says the same for everybody and explains KFA. Below that, for example for a bicycle, there is only a neutral sentence: the app does not guess the vehicle.

**Nothing is stored.** The stored fixes and the files stay as they are. The limits are among `JUDGEMENT_SETTINGS`, so the summaries are calculated again once.

## Result

Synthetic travel with an error of about 3 m, a fix a second, seed 101. `scripts/dev.sh node packages/core/tools/travel-report.ts` prints this and more. "Before" is the distance after KFA.

| Travel | True, mi | Before, mi | Now, mi | Card | Without measured speeds |
|---|---|---|---|---|---|
| Drive at 30 mph, 20 min | 9.99 | 0.00 | 9.99 | neutral | the same |
| Drive at 50 mph, 20 min | 16.65 | 0.00 | 16.65 | playful | the same |
| Drive at 70 mph, 20 min | 23.31 | 0.00 | 23.31 | playful | the same |
| Stop-and-go, 50 s at 35 mph, 30 s at rest | 9.72 | 0.00 | 9.75 | neutral | KFA |
| Drive at 45 mph with stops of 90 s | 15.75 | 0.00 | 15.79 | neutral | KFA |
| Flight at 500 mph with gaps of 4 min | 249.86 | 0.00 | 149.59 | playful | the same |
| Bicycle at 14 mph | 7.00 | 7.00 | 7.00 | neutral | the same |
| Bicycle at 15 mph | 7.50 | 0.03 | 7.50 | neutral | the same |
| Bicycle at 8 to 22 mph | 13.59 | 3.63 | 13.59 | neutral | KFA |
| Bicycle at 10 mph | 5.00 | 5.00 | 5.00 | none | the same |
| Run at 8 mph | 4.00 | 4.00 | 4.00 | none | the same |
| Run at 13 mph | 6.50 | 6.50 | 6.50 | none | the same |
| Walk with three slides of 1.2 km | 1.56 | 1.56 | 1.56 | none | the same |

None of the error cases of ADR-1074 and none of the paths of ADR-1099 is taken for a ride, with or without measured speeds.

## What it cannot do

- **The measured speed is simulated here.** Whether it stays low on real phones while the positions slide has to be checked by hand. If it follows the positions, a bad walk could be taken for a drive.
- **A receiver that always reports 0**, or a speed for less than 40% of the fixes, leaves a drive to KFA.
- **A stop or a jam of more than 5 minutes** counts as a part on foot, so KFA applies to the whole recording as before.
- **A GPX file of a drive with stops** stays with KFA. A walk with one slide of more than 10 minutes at more than 6 m/s in a file without speeds would be taken for a ride.
- **At most 5 minutes on foot** beside a ride are shown with it.

## Consequences

- The record screen, also just after Stop, the preview of a GPX file and following a route still use the judged route (steps 2 and 3 of #168).
- The list does not say yet that a recording was not made on foot: that needs a migration (step 2).
- The distance of a flight with gaps is incomplete, and the screen says so.
