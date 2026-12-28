# ADR-1119: A followed route is matched step by step along itself, and being off it takes 40 m for 30 s

- **Status:** Accepted
- **Date:** 2026-12-26

## Context

A saved recording, also one from a GPX file, is to be shown under the route being recorded, with the distance left along it (#119). The nearest point of the route does not tell how far one has got: routes go back the way they came, cross themselves and go round twice. The receiver errs by metres all the time, and now and then by much more (ADR-1074, ADR-1099).

## Decision

**What is followed** is a recording, chosen on its screen with "Follow this route". Only its id and its start are stored, not a copy of the route, so nothing of a deleted recording stays behind. The start is compared because an id can be used again, and because previews in the browser share their settings but not their recordings (ADR-1059). The choice outlives the app, and ends with Stop or with one tap on "Stop following". Nothing is sent anywhere. Of a recording that was made on foot only in parts, those parts are followed, and one without any is not offered (ADR-1168).

**On the map** the followed route is a double blue line with a white edge, wider than the single one that is recorded and under it. So they differ in shape and brightness, not only in colour, and both are seen where one lies on the other. Before the first position the map shows the whole route. A dashed line was tried first: the browser drew it, the Android emulator only its edge.

**In words** there is one line in the panel, where a thumb reaches it: "3.21 km left", "1.20 km to the start" when the route is walked against its direction, or "120 m from the route". No sound, no vibration, no announcement.

**Progress** (`follow.ts`) is calculated from the judged route, the part that can still change on a copy.

- The route gets a node every 10 m. Boxes around 32 nodes each find those near a position.
- Every 10 m walked, each place on the route within 40 m is a guess, in both directions. Its cost is how much the way along the route differs from the way walked, and a little for lying to the side. The cheapest wins. This is the usual matching to a road network by a [hidden Markov model](https://www.microsoft.com/en-us/research/publication/hidden-markov-map-matching-noise-sparseness/), on a network of one road.
- **A guess goes on along the route only.** Another part that is near is never taken instead, however near it is. Only who has lost the route begins anew, at the place that is nearest along the route to where it was left.
- At the start the earlier pass and the direction of the route are preferred, until 40 m speak against it. Turning round on the way counts after about 50 m.
- **A loop** counts until one is back where it was joined, since many begin at another car park than the author of the file. Every other route counts to its end, also one that comes by the joining place several times.

**Off the route** is who has been more than 40 m from it for 30 s. The same line shows the distance to it before it is reached.

## Result

Synthetic walks and errors as in ADR-1074 and ADR-1099. The followed route has errors of its own, from other seeds. `scripts/dev.sh node packages/core/tools/follow-report.ts` prints all of this.

Taken for off the route while on it, times an hour. First the rough receiver of ADR-1099 on a route with a point every 30 s (67 hours), then the errors of ADR-1074 (170 hours):

| | 0 s | 10 s | 20 s | 30 s | 60 s |
|---|---|---|---|---|---|
| 20 m | 4.06 / 0.83 | 2.19 / 0.74 | 0.40 / 0.67 | 0.12 / 0.50 | 0.09 / 0.19 |
| 30 m | 0.84 / 0.64 | 0.22 / 0.56 | 0.00 / 0.41 | 0.00 / 0.16 | 0.00 / 0.03 |
| **40 m** | 0.06 / 0.40 | 0.01 / 0.31 | 0.00 / 0.14 | **0.00 / 0.04** | 0.00 / 0.00 |
| 50 m | 0.00 / 0.25 | 0.00 / 0.15 | 0.00 / 0.02 | 0.00 / 0.02 | 0.00 / 0.00 |
| 75 m | 0.00 / 0.09 | 0.00 / 0.02 | 0.00 / 0.01 | 0.00 / 0.01 | 0.00 / 0.00 |

Metres walked after a missed turning until it is noticed, mean, at 90 and at 20 degrees:

| | 0 s | 10 s | 20 s | 30 s | 60 s |
|---|---|---|---|---|---|
| 20 m | 25 / 66 | 39 / 80 | 53 / 94 | 67 / 108 | 109 / 150 |
| 30 m | 35 / 95 | 49 / 109 | 63 / 123 | 77 / 137 | 119 / 179 |
| **40 m** | 45 / 123 | 59 / 137 | 73 / 151 | **87 / 165** | 129 / 207 |
| 50 m | 55 / 150 | 69 / 164 | 83 / 178 | 97 / 192 | 139 / 234 |
| 75 m | 82 / 223 | 96 / 238 | 110 / 252 | 124 / 266 | 166 / 308 |

40 m and 30 s give no false alarm with ordinary errors, and one in 25 hours with the gross ones. 50 m and 20 s do as well. The smaller distance was taken because it tells a parallel way apart.

Distance left, off by metres, mean and most of 20 seeds:

| Route | No error | Steady | Wobbly | Rough |
|---|---|---|---|---|
| there and back, 2 km | 1, 3 | 2, 11 | 5, 25 | 8, 42 |
| a loop, 1.6 km | 0, 1 | 2, 11 | 5, 26 | 8, 42 |
| the loop twice | 0, 2 | 3, 13 | 5, 26 | 9, 42 |
| a figure of eight, 2.4 km | 0, 2 | 3, 11 | 5, 22 | 8, 34 |
| switchbacks of 26 m | 1, 6 | 14, 107 | 28, 149 | 34, 164 |

**Time.** With V8's interpreter alone (`--jitless`), which is closer to Hermes, on the development host (Core i5-7260U): a route of 100,000 points and 142 km is prepared in 0.1 s, and 100,000 positions on it take 4 s, at most 1.2 ms each. If it goes round the same circle 25 times it is 13 s and at most 22 ms. A second of recording is one position and those that can still change. Reading the followed recording takes longer than all this, since it is judged anew after each start of the app: about 10 s for 100,000 points (ADR-1099), and 9 s in the Android emulator from the tap until the route is ready. It has not been measured on a phone.

## Consequences

- A GPX file without times cannot be followed, because it cannot be added (ADR-1042). Many planned routes are such files (#121).
- On tight switchbacks the distance left can be off by the length of a few legs.
- A way that runs less than 40 m beside the route is taken for it.
- A recording that is started late on a loop counts to that place, not to the start of the file.
- Whoever goes over to another part of the route at a crossing sees the old distance until the route is lost there, about 90 m on.
- Gaps in the followed recording are neither drawn nor counted.
- The button that brings the map back to the position is called "My position", since "Follow" would now mean two things. It stands among the numbers, the notice and the credit, and so lies on none of them with large text (#115).
