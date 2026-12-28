# ADR-1153: A card tells the fastest thing that KFA took out, by definitions that can be checked by hand

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

KFA (ADR-1166) works silently, apart from a count of corrected points. A card on the screen of a recording is to show in a light tone what it took out (#153). A joke with wrong figures is none, so each figure needs a definition, and what is not certain is left out.

## Decision

`cleanUp` in `packages/core` calculates the card from the fixes as received and their judgements when the recording is opened. Nothing is stored, and the route, its numbers, the summaries and the files do not change.

**What counts**

- A **run** is a row of fixes that KFA left out or moved because nobody on foot could have been there, or not at the pace of the moment (reasons `speed` and `pace` of ADR-1074). Drift at rest, wrong times, altitudes and the smoothing do not count.
- The **legs** of a run lead from the last fix in use before it to its first, between its fixes, and from its last to the next fix in use. All positions are those received.
- Nothing is counted across a pause, or across more than 15 s between two fixes. A run ends there, without a leg to the other side. This holds for files too, although their route is connected (ADR-1042): nobody knows what was in between. A run also ends at a jump, where nobody knows which of the two places was right.
- A leg needs at least **0.5 s** to have a speed. An ordinary error of 10 m gives 20 m/s in that time, which is still below the next limit. In a tenth of a second it would be 224 mph. A leg without time, or with time that goes back, is not used at all.
- A run is **notable** when one of its legs is faster than **50 mph** (22.352 m/s). Then all its points count.

**What may have been a ride does not count,** since the positions can have been right:

- a run that begins or ends less than 60 s from a ride (ADR-1168), whose boundary is not known better than that,
- a run in which the median of the speeds measured by the receiver is above 6 m/s, the limit of ADR-1168,
- without measured speeds, a run of more than 120 s.

**The figures**

| Figure | Definition |
|---|---|
| Length, time and speed | Of the fastest leg: `d`, `T` and `v = d / T` |
| Walking, moving or standing, before and after | The speed on the judged route over up to 10 s, and at least 5 s, right before and after the run. Up to 1 km/h is standing still, up to 2.2 m/s is walking, above that it is called moving, since it can be a run or a bicycle |
| Highest speed of the gentlest trip | `2 v - v0`, with `v0` the higher one of the speeds before and after |
| Acceleration | `4 (v - v0) / T`, divided by 9.80665 m/s², rounded **down** to whole g; not shown below 1 g |
| How long it took | From the fix in use before the run to the one after it |
| Impossible points | The fixes of all notable runs |
| What never happened | For each notable run the sum of its legs, less the straight distance between the fixes in use on both sides; where one side is missing, the sum of the legs. Not shown below 1 m |

The gentlest trip speeds up evenly for half of the time and brakes evenly in the other half. From `d = v0 T + a T² / 4` follows `a`. No trip of that length in that time, with `v0` at both ends, has a smaller greatest acceleration ([constant acceleration](https://openstax.org/books/university-physics-volume-1/pages/3-4-motion-with-constant-acceleration), [standard gravity](https://physics.nist.gov/cgi-bin/cuu/Value?gn)). So "at least" is true under the condition that the sentence names. It stands only before the acceleration: another trip can have a lower highest speed. If neither `v0` is known, the sentence is left out.

**An example to check by hand.** On a walk at 1.4 m/s with a fix a second, one fix is 500 m to the side. Both legs are 500 m in 1 s, 1,800 km/h. The gentlest trip has 2 × 500 - 1.4 = 998.6 m/s, 3,595 km/h, and 4 × 498.6 / 9.80665 = 203.4 g. The legs are 1,000 m together and 2.8 m were walked, so 997 m never happened.

**The card** has the title "What KFA cleaned up" and explains the name in its last sentence as the clean-up for routes on foot (ADR-1166). It has no place, only the time of day. Lengths and speeds follow the units of the user. A screen reader hears the same sentences with the units in full, and "times the force of gravity" for g. Below stands that smaller corrections are not counted, since the switch for the received points names a higher number.

**No card** when no run is notable, when the recording or the user's choice says that it was not made on foot, and when no route is reliable (ADR-1178). Beside a ride it is about the parts on foot only.

## Consequences

- The limit of 50 mph has little data behind it. It can be changed without touching the judgement.
- Scattered positions under a roof can pass it, 25 m from one second to the next.
- A ride of less than 2 minutes in a file without measured speeds passes for an error of the receiver when it is faster than 50 mph.
- The card stands only on the screen of a recording, not on the record screen after Stop. A version to share is a later step.
