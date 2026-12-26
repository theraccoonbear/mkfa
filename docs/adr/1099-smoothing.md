# ADR-1099: The judged route is smoothed by a local fit in time

- **Status:** Accepted; the climb shown is that of the ground by ADR-1110
- **Date:** 2026-12-25

## Context

The judgement of ADR-1074 removes positions that cannot be true. What stays is the ordinary wobble: every fix is a few metres off, and with a fix each second the line zigzags. A walk of 66 minutes came out as 3.15 miles, but as 2.71 with only every tenth fix, and with a climb of 420 m although its lowest and highest points are 55 m apart (#99). The accuracy of a fix is known in a recording and not in a GPX file.

What is published, read on 2026-12-25:

- [Ranacher and others](https://arxiv.org/abs/1504.04504) show why errors make distances longer on average, never shorter, when fixes are close together, and that it depends on how alike the errors of neighbours are: errors that change slowly cancel out. So a method must be tested with errors that are correlated in time. They found this correlation with pedestrians and cars.
- [Schuessler and Axhausen](https://www.research-collection.ethz.ch/server/api/core/bitstreams/c396bde5-ee10-4540-8b1e-ecae0dd0ff4e/content) smooth the tracks of 4882 people, each coordinate alone, with a mean weighted by a normal distribution of 10 s.
- [Hastie and Loader](https://sites.stat.washington.edu/courses/stat527/s13/readings/hastieloader93.pdf) show that such a mean is biased at the ends, where fixes are uneven, and where the curve bends, and that a line or a parabola fitted locally with the same weights corrects this by itself.
- [Jun and others](https://journals.sagepub.com/doi/10.1177/0361198106197200117) compare methods on vehicles and recommend a modified Kalman filter; only summaries of this one could be read. Used after the fact, a Kalman filter is run back as well, as the [Rauch-Tung-Striebel smoother](https://filterpy.readthedocs.io/en/latest/kalman/KalmanFilter.html).
- [GPS Visualizer](https://www.gpsvisualizer.com/tutorials/elevation_gain.php) shows a loop with 1080 m of climb for which the raw altitudes of a receiver give 2326 m, and that a threshold alone does not repair it.

No comparison of these methods for the distance of walks was found.

## Decision

**A weighted local fit** (`smooth.ts`), after the judgement and before anything is drawn or calculated. Around each fix a parabola in time is fitted to latitude and longitude, and its value at the time of the fix is the new position. A parabola bends with the route, where a mean cuts the corner.

- **Weights** follow a normal distribution of 5 s, cut at 2.5 times that.
- **Accuracy:** a fix weighs by the inverse square of its accuracy. The 5 s are for an accuracy of 4 m, which is also assumed where none is given. They shrink and grow in proportion to it, from 2.5 to 7.5 s, so that a good receiver keeps more detail.
- **Altitude** is fitted by a line, with 10 s, since slopes change more slowly than directions. The threshold of 10 m (ADR-1002) stays.
- **Rests** keep the one position that the judgement gave them, and so does the way into and out of them. Segments, gaps and jumps separate: nothing beyond them counts. Fixes further apart than the window stay where they are.
- **Which fixes are corrected** is still the judgement's answer. Smoothing moves nearly all of them a little and is not counted. So the switch to the points as received is always there now, not only when something was corrected.
- **While recording,** a point is final 25 s after its judgement is. Until then it is provisional, as in ADR-1074, and all parts together equal the route smoothed at once.

The received fixes, the GPX export and the raw data stay as they are.

**Why not the Kalman smoother.** It was the better method to compare with. Over the walks used for tuning both are off by 2.0% on average. On the others below, neither is always ahead. It needs two passes, and a start again from the end for each provisional part, where the fit is one sum over a window. A fit that chooses between a narrow and a wide window came to 1.8%, which does not justify a second set of numbers. One that prefers the side of a corner that fits better left most of the wobble in.

## Result

Synthetic walks from a public landmark. Their errors are sums of Gauss-Markov processes. `steady` changes from one second to the next like the wobblier of the two phones of the TU Wien dataset. `wobbly` and `rough` lie on both sides of the walk of #99, by how much shorter it gets when fixes are left out. The numbers above were chosen with five other paths and other seeds. `scripts/dev.sh node packages/core/tools/smooth-report.ts` prints this with the error of positions, and for a fix every 5 s.

Distance off in %, mean of 20 seeds, judged only / Kalman smoother / **this method**:

| Path | No error | Steady | Wobbly | Rough | Rough, accuracy unknown |
|---|---|---|---|---|---|
| straight walk | 0.0 / 0.0 / **0.0** | 1.9 / 0.2 / **0.4** | 7.4 / 1.2 / **1.8** | 20.8 / 2.5 / **3.2** | 20.8 / 4.9 / **5.2** |
| winding trail | 0.0 / -1.0 / **-0.4** | 2.3 / -0.6 / **0.2** | 9.4 / -0.2 / **1.2** | 26.4 / 0.1 / **2.0** | 26.4 / 5.0 / **5.6** |
| street corners | 0.0 / -1.4 / **-0.9** | 1.7 / -1.2 / **-0.5** | 6.7 / -1.1 / **-0.1** | 19.2 / -0.9 / **0.4** | 19.2 / 2.6 / **3.0** |
| switchbacks of 26 m | 0.0 / -7.0 / **-4.2** | 4.9 / -6.1 / **-2.7** | 17.1 / -9.3 / **-5.6** | 53.3 / -6.1 / **-1.1** | 53.3 / 7.0 / **8.4** |
| walk and run | 0.0 / 0.0 / **0.0** | 0.8 / 0.1 / **0.2** | 3.2 / 0.5 / **0.8** | 8.8 / 1.0 / **1.4** | 8.8 / 2.1 / **2.2** |
| running bends | 0.0 / -1.0 / **-0.3** | 0.4 / -0.8 / **-0.1** | 1.2 / -1.9 / **-1.0** | 3.4 / -4.0 / **-2.0** | 3.4 / -0.4 / **-0.1** |
| walk with rests | 0.0 / 0.4 / **0.2** | 4.1 / 1.2 / **1.4** | 12.5 / 3.1 / **4.0** | 35.0 / 7.2 / **8.9** | 35.0 / 11.5 / **11.9** |
| level hour | 0.0 / 0.0 / **0.0** | 2.1 / 0.3 / **0.5** | 8.0 / 1.3 / **1.9** | 22.5 / 2.7 / **3.5** | 22.5 / 5.2 / **5.5** |

The mean of 10 s shortens the switchbacks by 42% and the running bends by 21%. A fix every 10 s shortens them by 11% and 3%.

Climb off in m, judged only / **this method**:

| Path (true climb) | No error | Steady | Wobbly | Rough |
|---|---|---|---|---|
| straight walk (38) | 0 / **-1** | 1 / **0** | 6 / **2** | 50 / **11** |
| switchbacks of 26 m (127) | 0 / **0** | 0 / **0** | 2 / **1** | 29 / **5** |
| walk with rests (51) | 0 / **0** | 26 / **18** | 46 / **33** | 129 / **59** |
| hills of 25 m (100) | 0 / **-7** | 1 / **-7** | 12 / **-2** | 64 / **13** |
| level hour (0) | 0 / **0** | 4 / **0** | 117 / **60** | 362 / **160** |

**Real phones with a reference.** On the 40 walks of the TU Wien dataset (ADR-1074, `tools/judge-rtk.ts`) the distance goes from 1.1% too long to 1.0% too short, and the mean amount by which a walk is off from 1.6% to 1.8%. That is not better. But the reference itself, taken every second on walks of about 200 m with many turns, loses 0.9% when it is smoothed the same way. So the wobble of the receivers is gone, and what is lost are small real movements. The error of a position stays at 2.4 m.

**Recordings without a reference.** The walk of #99 goes from 3.15 to 2.73 miles and from 420 to 308 m of climb. Four others with a fix every 1 to 9 s lose 1 to 9%, the 9% on one of 0.1 miles.

**Time.** 100,000 fixes take 0.5 s after 0.8 s for the judgement in Node on the development host (Core i5-7260U). With V8's interpreter alone (`--jitless`), which is closer to Hermes, it is 3.7 s after 6.0 s, and at most 6 ms for the 50 fixes of one turn. It has not been measured on a phone.

## What it cannot do

- **Errors that change slowly** stay. The position is hardly better, only the line is calmer.
- **Climb** is still too large with a bad receiver: its altitude drifts by more than 10 m over minutes, like a hill. A longer window would lose real hills: with 30 s, a third of those that rise 30 m in two minutes. ADR-1110 therefore takes the height of the ground under the smoothed route.
- **Tight switchbacks** lose 1 to 2 m at each turn. With fixes 5 s apart that are also inaccurate, they come out up to 11% short, worse than without smoothing.
- **Stops of less than 90 s,** which are no rest for the judgement, still add distance.
- How accuracy goes with the wobble is an assumption of the synthetic walks. Only the two phones of the TU Wien dataset support it.

## Consequences

- Summaries are calculated anew once, since their version contains the numbers of the smoothing too (ADR-1040).
- The number on the screen no longer matches what another program calculates from the exported file.
