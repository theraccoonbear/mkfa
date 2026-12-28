# ADR-1074: Fixes are judged by the cheapest explanation at the pace of the moment

- **Status:** Accepted; extended to scattered fixes and the ways to a rest (#84), and used by the app (#88), on 2026-12-25; its route is smoothed by ADR-1099; rides are shown without it by ADR-1168; when no route is reliable, ADR-1178 applies
- **Date:** 2026-12-25

## Context

A flaky receiver gives a hiker 700 mph, and the app draws and counts it (#74). The errors are seldom single points: the receiver slides away over dozens of fixes, stays there, and catches up in steps that get shorter. The fixes of such a group agree with each other, so a look at the neighbours does not find them. The owner decided: foot travel only, 12 mph (5.4 m/s) as the ceiling, and below it a limit that follows the pace of the moment, from a short window and not from an average over the whole route.

What others do, read on 2026-12-25:

- [OsmAnd](https://github.com/osmandapp/OsmAnd/blob/732d1f6df9095bd09f872a8c8a3f6072443ba676/OsmAnd/src/net/osmand/plus/plugins/monitoring/SavingTrackHelper.java#L596) drops fixes below a distance or speed or above an accuracy that the user sets. [OpenTracks](https://github.com/OpenTracksApp/OpenTracks/blob/3c23a9f5400c7b5b914a221469d76cc019a18296/src/main/java/de/dennisguse/opentracks/services/TrackRecordingManager.java#L197) has a threshold for the accuracy and begins a new segment after a long step. Both trust what the receiver says about itself.
- [GraphHopper](https://github.com/graphhopper/graphhopper/blob/772ddedf264eea2f11d046e94c88236af807ee1c/map-matching/src/main/java/com/graphhopper/matching/MapMatching.java#L398) thins the fixes and matches them to roads, which a hiker off the road does not have.
- [GPSBabel's Kalman filter](https://github.com/GPSBabel/gpsbabel/blob/6b0822b81ac054c1b7792e8adbcb955d93baa662/kalman.cc) first removes what is too fast from the last accepted point, with one greatest speed for the track, chosen from its median speed. Then it smooths, which moves every fix.
- A [Hampel filter](https://www.mathworks.com/help/signal/ref/hampel.html) compares with the median of a window, so a group longer than half of it wins. A Kalman filter with a [Rauch-Tung-Striebel smoother](https://filterpy.readthedocs.io/en/latest/kalman/KalmanFilter.html), or [several models at once](https://filterpy.readthedocs.io/en/latest/kalman/IMMEstimator.html), needs a decision about outliers before it, and moves good fixes too.
- [Custers and others](https://doi.org/10.1145/3347146.3359363) look for the largest set of fixes in which each can be reached from the one before at a greatest speed, as a longest path. A group counts only by its size, whether it agrees with itself or not. In their experiments this beats greedy filters. [MoveTk](https://github.com/movetk/movetk) implements it.

Two simple methods are the baseline, both at 8 mph plus 5 m. **Forward** keeps what can be reached from the last kept fix. **Hindsight** is the longest path of Custers and others.

## Decision

**The longest path, with prices** (`chain.ts`). Leaving a fix out has a price, a step between two kept ones that is hard to explain has another, and the cheapest explanation of all fixes wins. No step costs more than a jump, the price of about 60 fixes. So a wrong group goes, but a position that stays far away for longer is believed, with a jump before it that is never connected.

**Two passes** (`judge.ts`). The first knows only the ceiling. What it keeps tells the pace: the median speed in a window of 120 s around each fix. The second decides again about all fixes, with a limit from that pace: twice the pace plus 0.5 m/s for a short burst, 1.4 times plus 0.5 m/s for a step of 30 s or more, never above the ceiling. What exceeds it has a price by the metre, so a sprint, which really gets somewhere, is cheaper to keep than to leave out.

- Speeds are judged over 10 s where there are fixes for it, with 10 m for the error of the positions, 5 m against the pace.
- **A single step** has a margin of 1 m, and 0.3 m more for each second it takes, up to 5 m. The error of a receiver that works changes slowly, and under a roof the fixes are scattered: each step is long, but over 10 s they cancel out. The rule is the same at the start and in the middle.
- **The start** takes the first pace that is known after it. It waits for that, up to 400 fixes, and falls back on 2.2 m/s.
- A slide must not raise its own limit. So no speed counts towards the pace within 60 s of a wrong fix, and until enough is known again the last pace holds.
- **Rest:** what stays within 12 m for 90 s is moved to its middle, as is what follows within 12 m of that. The way in and out is put on a line, at 1.4 m/s, so that nobody leaps to the middle.
- **Altitudes** go through the same choice on their own: 12 m, 0.6 m for each metre on the ground and 0.2 m/s are allowed.

**Judgement.** Each fix is `kept`, `moved` with an estimated position, or `leftOut`, with a reason. A wrong fix is moved to the line between its neighbours when they are at most 60 s or 100 m apart and the way between them fits the pace. A fix with a wrong time is left out. The stored fixes are only read.

**While recording,** `Judge.add` returns the judgements that have become final, and `provisional()` the rest as it stands. Together they equal the judgement of all fixes at once, by construction: `judgeFixes` is the same code.

**Accuracy** only makes a fix cheaper to leave out when it is worse than 50 m. A good one is no evidence, since bad receivers claim it for wrong fixes. **The measured speed** is not used, because GPX files have none and its own errors are unknown. Each segment is judged alone.

## Result

Synthetic routes from a public landmark, with the errors of #74 from a seeded generator; mean of 20 seeds that were not used to choose the constants. `scripts/dev.sh node packages/core/tools/judge-report.ts` prints this with the errors of position and climb, for a fix every 30 s, and for other windows. Distance: raw / forward / hindsight / this method. Caught: hindsight / this method.

| Case | Distance off, 1 s | Wrong caught, 1 s | Distance off, 1 to 30 s | Wrong caught, 1 to 30 s |
|---|---|---|---|---|
| clean walk | 0.5% / 0.5% / 0.5% / 0.5% | - / - | 0.3% / 0.3% / 0.3% / 0.3% | - / - |
| clean run | 0.1% / 0.1% / 0.1% / 0.1% | - / - | 0.4% / 0.4% / 0.4% / 0.4% | - / - |
| clean switchbacks | 0.9% / 0.9% / 0.9% / 0.9% | - / - | 6.8% / 6.8% / 6.8% / 6.8% | - / - |
| walk, run, walk | 0.1% / 0.1% / 0.1% / 0.1% | - / - | 0.2% / 0.2% / 0.2% / 0.2% | - / - |
| sprint of 15 s | 0.3% / 0.3% / 0.3% / 0.3% | - / - | 0.4% / 0.4% / 0.4% / 0.4% | - / - |
| tunnel of 2 min | 0.2% / 0.2% / 0.2% / 0.2% | - / - | 0.4% / 0.4% / 0.4% / 0.4% | - / - |
| single jumps | 859.7% / 0.5% / 0.5% / 0.5% | 100.0% / 100.0% | 849.6% / 0.3% / 0.3% / 0.3% | 100.0% / 100.0% |
| groups of 2 to 10 | 281.7% / 0.5% / 0.5% / 0.5% | 100.0% / 100.0% | 249.0% / 3.2% / 0.3% / 0.3% | 100.0% / 100.0% |
| groups of 11 to 30 | 153.6% / 1.0% / 0.6% / 0.4% | 99.0% / 100.0% | 153.9% / 14.0% / 6.5% / 2.1% | 84.6% / 94.7% |
| near groups, 20 to 50 m | 14.4% / 8.6% / 2.5% / 1.6% | 82.1% / 89.6% | 12.1% / 9.5% / 9.6% / 8.1% | 12.2% / 18.2% |
| bad start | 81.6% / 59.8% / 0.6% / 0.6% | 100.0% / 100.0% | 77.7% / 51.7% / 4.9% / 4.9% | 95.0% / 95.0% |
| start under a roof | 71.1% / 9.9% / 8.6% / 4.5% | 76.3% / 84.1% | 8.0% / 3.9% / 3.8% / 3.3% | 31.6% / 30.3% |
| settling start | 23.8% / 11.0% / 9.8% / 4.7% | 43.0% / 83.0% | 5.3% / 4.8% / 3.7% / 2.8% | 11.0% / 47.2% |
| through buildings | 42.4% / 6.8% / 6.8% / 4.0% | 80.6% / 92.0% | 9.8% / 4.5% / 4.5% / 3.8% | 43.5% / 55.8% |
| slide, then catching up | 166.8% / 42.0% / 12.0% / 3.4% | 84.3% / 96.3% | 147.5% / 14.3% / 4.7% / 1.3% | 92.1% / 96.3% |
| slide that gathers speed | 180.4% / 39.8% / 29.0% / 9.9% | 59.3% / 85.2% | 181.9% / 8.8% / 8.8% / 4.6% | 84.7% / 91.9% |
| several leaps | 349.5% / 1.5% / 0.5% / 0.5% | 100.0% / 100.0% | 321.4% / 14.1% / 7.5% / 3.2% | 89.8% / 95.4% |
| slide at 3 to 5 m/s | 12.2% / 12.2% / 12.2% / 12.2% | 0.0% / 0.3% | 11.4% / 11.1% / 11.3% / 10.8% | 3.7% / 11.3% |
| slow slide | 3.3% / 3.3% / 3.3% / 3.3% | 0.0% / 0.0% | 2.6% / 2.6% / 2.6% / 2.6% | 0.0% / 0.0% |
| drift at rest | 47.8% / 47.8% / 47.8% / 3.3% | 0.0% / 100.0% | 10.6% / 10.6% / 10.6% / 0.8% | 0.0% / 100.0% |
| altitude spikes | 0.5% / 0.5% / 0.5% / 0.5% | 0.0% / 100.0% | 0.3% / 0.3% / 0.3% / 0.3% | 0.0% / 99.8% |
| repeated times | 0.5% / 0.5% / 0.5% / 0.5% | 0.0% / 100.0% | 0.3% / 0.3% / 0.3% / 0.3% | 54.0% / 100.0% |
| shifted times | 0.5% / 45.8% / 0.5% / 0.5% | 100.0% / 100.0% | 0.3% / 40.0% / 0.3% / 0.3% | 100.0% / 100.0% |

**The window.** At 30 and 60 s a slide takes over the pace: of "slide that gathers speed" 51% are caught with a fix a second, against 85% at 120 s. 240 and 480 s are no better, so the shortest that works is used.

**Real phones.** The [TU Wien dataset](https://researchdata.tuwien.ac.at/records/y6gxm-6mg51) (CC BY 4.0) has two phones carried along a reference trajectory of centimetre accuracy. `tools/judge-rtk.ts` downloads it (650 MB, pinned) and compares 40 walks, 7083 fixes and 9 km. The receivers were good, so there is nothing to catch. No fix is left out, 208 are moved as rests, the error is 2.38 m instead of 2.37 m, the largest is 9.5 m as before, and the distance is 1.1% too long instead of 1.3%. The margin of a single step makes no difference here between 0.5 and 5 m. This shows that good tracks survive, not that errors are found. No free dataset on foot with both a reference and gross errors was found.

**Time.** 100,000 fixes take 1.2 to 2.2 s in Node on the development host (Core i5-7260U), and 8 s with V8's interpreter alone (`--jitless`), which is closer to Hermes. If nothing in them makes sense it is 8 to 12 s and 77 s. It has not been measured on a phone.

## What it cannot do

- **A slide at a walking or running speed** and back, without a leap, looks like a detour. With a fix a second hardly any of them is found.
- **Few fixes:** at one every 30 s nearly any place is within reach, and a wrong group of more than a few cannot be told from the route. Good fixes suffer there: of those around groups of 11 to 30, 28% are touched, against 9% by hindsight, although the distance is closer (22% off, against 41%).
- **The beginning of a slide** stays while it is no faster than the pace allows.
- **A wrong position for longer** than about 60 fixes is believed, with a jump before and after it.
- **A slow walk within 12 m** for 90 s is taken for a rest.
- **A start that settles** in steps that add up to a short run looks like one, so a part of it stays. In the synthetic case the distance of a walk of 4 minutes is 4.7% off instead of 23.8%.
- **A short sprint** loses some good fixes when they come every 1 to 30 s: 1.9%, against 0.8% by hindsight. With a fix a second it loses none.
- Between two fixes 1 s apart up to 17 mph remained in the recordings looked at, a few metres of error.
- A ride in a car or on a ferry is cut to pieces. That is the owner's decision. A ride that is found, in a part of a recording or in all of it, is not judged any more but shown as received (ADR-1168).

## In the app

Everything that is drawn or calculated uses the judged route, smoothed since #99 (ADR-1099): the line, distance, pace, splits, climb and profile, the list, and the preview of a GPX file (#88). `JudgedRoute` in `packages/core` turns fixes into judged points as they come.

- **Gaps.** The 15 s of ADR-1005 are measured between received fixes, also those left out, because the receiver was running then. A fix with a wrong time does not count. `JudgedRoute` begins a new segment at each gap, so `extendTrack` gets `Infinity` for its points. Within a stretch the profile ends only where a point has no altitude, not where fixes were left out.
- **While recording,** the final part of the route grows, and the provisional rest is put on top at each poll. So the line and the distance can still change at their end.
- **Turns.** Fixes are judged 50 at a time, and after 40 ms others get their turn, as when a file is read.
- **The received points** are one switch away on the screen of a recording. The map then has the line as received, with crosses for fixes that were left out and diamonds for those that were moved (ADR-1139), and does not move itself. The numbers stay those of the judged route. The number of corrected points is only there when something was corrected. The switch is always there, since the line is smoothed (ADR-1099). A fix that was moved by less than 1 cm does not count.
- **The list.** Summaries are calculated anew when the list is opened, newest first (ADR-1040). Their version now contains every number that the judgement is made with, and the result for a made-up walk with errors of any size. A change of the rules that shows in neither needs the prefix raised.

**Files hold the received points.** #74 names the export among what uses the judged route; this deviates from it. A file is also the copy that stays when a browser deletes its recordings (ADR-1059), and an estimate cannot be turned back into what was received. When the file is opened here again it is judged again, by the method of that day. The other way can still be added as a choice. The price is that another program shows the errors, so the app says before sharing that the points are as received.

## Consequences

- A judgement becomes final after about 340 fixes of a clean track with a fix a second, and after 1831 in the worst case measured. Until then it can change. A recording of a few minutes can stay provisional to its end.
- Old recordings can be judged again when the method changes, since nothing is stored.
- `scripts/judge-gpx.sh FILE` judges a local GPX file in a container without network and prints numbers only. With `-w` it also writes the corrected route beside the file.
