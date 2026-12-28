# ADR-1160: Gaps are listed with what was noted about them, and marked with rings

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

A finished recording ends its line at a pause, at an interruption and where no position came for more than 15 s (ADR-1005). All three looked the same, and only the sum of the missing time was told, from a minute on (#160). Since ADR-1159 the recorder notes what can explain a gap. In poor reception a recording can have dozens of gaps.

## Decision

**Three kinds of breaks**, found in the positions as received (`breaksOf` in `packages/core`):

| | What it is | Its length |
|---|---|---|
| Gap | More than 15 s between two positions of a segment | From position to position |
| Pause | The user paused and resumed | From tap to tap |
| Interruption | The recorder was ended | From position to position |

A jump of the position also ends the corrected line, but is none of these. A recording from a file has no breaks: the file does not say what they were (ADR-1042).

**The list** has the time, the length and the reason of each. It stands above the statistics. The time of gaps and interruptions is told as a sum. What else is missing, such as the wait for the first position, is told in the statistics as before. Distance and duration are counted as before.

**The five longest gaps are shown**, in the list and on the map, and all of them on request. Pauses and interruptions are always shown. A shortest length instead would hide a single short gap, or still show dozens. With five, a gap that is not shown is never longer than one that is.

**On the map** a small white ring with a dark edge marks both ends of a gap and of an interruption. A pause has no mark. Nothing is drawn between the rings, not even a dotted line: nobody knows the way. The brand kit has no symbol for this; the ring has the kit's colours, and is empty and smaller, unlike the symbol of the position. It lies under all symbols.

**A reason is what was noted, never a guess.** The first that applies:

| Said | When |
|---|---|
| Location was switched off, and on again, with the times | It was noted between the last position before and the first after |
| Battery saver was on, and what it does to location while the screen is off | It was on in that time, the screen was off, and Android says that this phone [limits location](https://developer.android.com/reference/android/os/PowerManager#getLocationPowerSaveMode()) then |
| The satellite receiver was stopped | It was noted in that time |
| Few satellites, or none, were in use at the start | Fewer than 4, in a report from the first 10 s. A receiver [uses four](https://www.faa.gov/about/office_org/headquarters_offices/ato/service_units/techops/navservices/gnss/gps/howitworks) for a full position |
| Positions arrived but could not be saved | Storage failed at the start of the gap, and positions were lost |
| Why the app ended, for an interruption | [Android's reason](https://developer.android.com/reference/android/app/ApplicationExitInfo) is a clear one, such as short memory |
| **The reason is not known** | In all other cases, and for all recordings from before ADR-1159 |

- Few satellites are what was measured, not the cause of it, so the text adds that the cause is not known.
- That the phone slept or was in doze is not said. It can follow from a gap as well as lead to it.
- `noFix` and `fixesBack` name the last position before the gap, so events and gaps are matched without comparing the clocks of the phone and the satellites. Only for storage the times are compared, with 5 s to spare. If the clocks differ by more, the reason is not known.

## Consequences

- Times of a gap are those of the satellites; those within a reason are of the phone's clock and can differ a little.
- The ends of a gap are often the least accurate positions, so the distance between them is not shown.
- Only Android notes events. In the browser the reason is never known.
- The rings are on the corrected line. Where the last positions before a gap were left out, the ring is a little before them.
- Other programs can show a gap in a GPX file as a pause; the panel before sharing says so.
