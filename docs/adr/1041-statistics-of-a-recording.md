# ADR-1041: Statistics are calculated when a recording is opened, and the profile is drawn with plain views

- **Status:** Accepted; elevations are those of the ground by ADR-1110; gaps and pauses are listed by ADR-1160; a recording not made on foot, or only in part, has other numbers by ADR-1168
- **Date:** 2026-12-25

## Context

The screen of a finished recording has to show moving time, average and moving speed or pace, climb and descent, splits and an elevation profile (#41), in kilometres or miles. ADR-1002 has the rules for a route given as one list of points. A recording is cut into stretches, between which nothing is measured (ADR-1005), and its duration leaves pauses out. Stored altitudes are above the ellipsoid (ADR-1036). A recording of 4 hours has 14,400 fixes.

## Decision

**What the numbers mean.** ADR-1002 applies within each stretch, and the results are added up:

| Number | Meaning |
|---|---|
| Duration | As on the recorder: pauses left out, interruptions and lost signal included |
| Moving time | The time between fixes of a stretch that ADR-1002 counts as moving, faster than 1 km/h |
| Average | Distance over duration: the two numbers at the top of the screen |
| Moving | Distance covered while moving, over moving time |
| Climb, descent | By ADR-1002, within the stretches: only changes of more than 3 m on the ground (ADR-1110), or of more than 10 m by GPS |
| Splits | Moving time and moving speed for each whole kilometre or mile of the distance, and for the rest |

Time without a position is in the duration but adds no distance, so it lowers the average. The screen lists the gaps (ADR-1160), and says from one minute on how much else is missing.

Splits show moving time because it adds up to the moving time above, and because it needs no rule for which split a pause or a lost signal belongs to. They appear from one whole kilometre or mile on, the first 50 at once and the others on request.

A rise during a pause or a gap is not counted, since the way it belongs to is not either: a lift taken during a pause is no climb. The price is that each stretch starts anew, so a recording with many gaps loses up to 10 m at each.

**Speed and pace** are both shown, because the app does not know the activity. Below 1 km/h there is no pace. Without a distance or a time there is a dash instead of a number.

**Nothing is stored.** The list shows none of these numbers, so the summary, its version and the database stay as they are (ADR-1040). Everything is calculated when the recording is opened, after the map is there: first the times, then in another task the elevations. The model of sea level is loaded only when a fix has an altitude. The heights of the ground follow when their tiles are there (ADR-1110).

**The profile** has the distance on its axis, so a rest takes no room and a pause can show as a step. Its line ends where a stretch ends, and where altitudes are missing for more than 15 s, the gap of ADR-1005; nothing is drawn across. Fixes that were left out (ADR-1074) do not end it. A recording from a file has no such gap within a segment (ADR-1042), so the profile of a sparse file is whole, and altitudes missing within a segment are not mentioned. Missing altitudes are mentioned below it, and a recording without any says that it has no elevation data. There is no profile below 100 m, where the error of a position is a large part of the length. The height axis covers at least 50 m, or the noise of a level route would look like mountains. The altitudes are smoothed with the route (ADR-1099), and nothing more is for the drawing.

**Drawn with views.** `profileColumns` in `packages/core` reduces the fixes to at most 200 columns with the lowest and highest elevation the line passes through in each, so no summit is lost. Each column is a few plain views. [`react-native-svg`](https://github.com/software-mansion/react-native-svg), alone or under a chart library, would add a native module for one filled line. Charts with gestures or several lines would be a reason to add it. The line shows small steps on closer look.

Axis labels have units and grow with the text size of the system; there are fewer of them when they need more room. For a screen reader the profile is one image with a sentence: length, start, lowest and highest elevation with their places, end.

**Units.** Kilometres with metres, or miles with feet, chosen in the list and on the screen of a recording, and valid for every distance, the recorder's too. The default is kilometres, as before; the region of the device is not asked. The setting is a small file written with [`expo-file-system`](https://docs.expo.dev/versions/latest/sdk/filesystem/) (MIT), which is part of the app already as a dependency of `expo`, and is read at once, so nothing appears in the wrong unit first. In the browser it is in `localStorage`. If it cannot be read or written, the app goes on with kilometres or with the choice made since it was opened.

**The map** keeps a fixed share of the screen above the statistics, because the route is fitted into it once. The line about missing map data (ADR-1032) is at its top there, with room above the route: at its usual place it covered the route on this small map.

**Example recordings** have made-up altitudes, one of them with a part missing.

## Consequences

- For 14,400 fixes, on the development host (Core i5-7260U) with V8's interpreter alone (`--jitless`), which is closer to Hermes: times 45 to 63 ms, model of sea level 113 ms, elevations 43 to 54 ms, columns 9 to 17 ms, splits 49 to 70 ms. With the compiler all of it takes about 150 ms the first time. The map and the distance do not wait for it.
- In Chromium on the same host, busy at the time, a recording of 14,400 fixes shows its distance after 0.03 to 0.05 s and the profile after 0.24 to 0.26 s, or 1.2 s the first time, with the model to load. The longest task blocked the page for 0.25 s then, and for 0.06 s later. Slowed down four times it was 0.33 to 0.42 s, with tasks of up to 0.16 s.
- On Hermes in a release build, on an emulator with 2 cores (Android 16, x86_64) on the same host and not on a phone, in four openings of such a recording: reading the fixes 0.45 to 0.57 s, times 0.09 to 0.23 s, splits 0.07 to 0.50 s, model of sea level 0.35 s once per start of the app, elevations 0.04 to 0.59 s, columns 0.01 to 0.20 s. The profile was there 1.2 to 2.5 s after the screen had opened. JavaScript was held up for 0.95 s at most, by the model and the elevations together; they have been two tasks since. The map and scrolling do not run in JavaScript.
- The average is lower than in apps that leave out rests or lost signal.
- The altitudes of phones are too noisy for the threshold of ADR-1002, so they are only used without the heights of the ground (ADR-1110).
- The statistics are calculated again each time a recording is opened, and the splits when the unit changes.
