# ADR-1110: Climb and profile use the height of the ground from terrain tiles

- **Status:** Accepted
- **Date:** 2026-12-26

## Context

A walk of 66 minutes shows 308 m of climb by GPS, also after smoothing (#110). The ground under the same route, from the elevation model of the U.S. Geological Survey (3DEP), gives 49 m with a threshold of 10 m and 70 m with one of 1 m. The altitude of a receiver drifts by 10 m and more over minutes, like hills, and no filter over time tells the two apart (ADR-1099).

[Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) are heights of the ground for the whole world, without a key, on Amazon S3. Any web page may read them. Each pixel of a PNG file [holds a height](https://github.com/tilezen/joerd/blob/master/docs/formats.md) in steps of 4 mm. Checked on 2026-12-26: the tiles around Devil's Lake date from 2017 and come from the model of USGS with a cell of 10 m.

## Decision

**Climb, descent, lowest and highest point and the profile** of a recording use the height of the ground under the judged and smoothed route (ADR-1074, ADR-1099), in the browser build and in the Android app. Received altitudes stay as they are, stored, in GPX files and in the raw data. A recording without any altitude now has a profile too.

**Zoom 13,** whose pixels are 14 m wide at 43° north. On a grid of 40,000 points around Devil's Lake the zooms 12 to 15 are equally far from 3DEP: 1.1 m in the middle, 3.7 m for 95%. On seven ways the climb of zoom 13 is within 3 m of that of zoom 15, and 10 m on the side of a steep slope, for which zoom 15 needs several times as many tiles; zoom 12 loses a little more. A walk needs one to four tiles of 100 kB.

**Between the pixels** heights are interpolated bilinearly, also from one tile to the next (`packages/core/src/terrain`).

**The threshold is 3 m** instead of the 10 m for GPS (ADR-1002). Climb in m on made-up ways through the park, at thresholds of 1 / 2 / 3 / 4 / 5 / 10 m. 3DEP has a cell of 1 m there and is taken on the true way. The others are means of 20 walks with the `rough` receiver of ADR-1099, smoothed:

| Way | 3DEP | **Tiles** | GPS |
|---|---|---|---|
| zigzag on the bluff | 838 / 835 / 830 / 830 / 830 / 801 | **808 / 807 / 806 / 803 / 801 / 785** | 939 / 930 / 923 / 916 / 906 / 876 |
| along the west bluff | 104 / 102 / 102 / 102 / 98 / 91 | **103 / 103 / 102 / 101 / 98 / 89** | 186 / 181 / 174 / 168 / 162 / 138 |
| across the valley | 318 / 318 / 318 / 315 / 315 / 309 | **316 / 316 / 313 / 313 / 313 / 307** | 465 / 456 / 447 / 438 / 428 / 391 |
| valley floor | 41 / 39 / 35 / 35 / 35 / 35 | **33 / 33 / 33 / 33 / 33 / 33** | 120 / 115 / 110 / 104 / 100 / 76 |
| low hills | 156 / 147 / 140 / 140 / 122 / 88 | **123 / 122 / 119 / 111 / 108 / 85** | 322 / 311 / 299 / 288 / 275 / 227 |
| on the lake | 7 / 5 / 5 / 5 / 0 / 0 | **4 / 4 / 4 / 1 / 0 / 0** | 105 / 101 / 97 / 91 / 87 / 67 |
| straight walk | 233 / 230 / 226 / 226 / 221 / 206 | **217 / 216 / 214 / 210 / 210 / 202** | 356 / 348 / 341 / 333 / 324 / 291 |
| level on a slope | 99 / 86 / 73 / 62 / 58 / 12 | **127 / 123 / 119 / 114 / 106 / 73** | 71 / 68 / 65 / 61 / 58 / 44 |

Up to 3 m the threshold makes little difference: the tiles are smooth, and a receiver that is a few metres off adds next to nothing. Above that, real low hills get lost. So it is the largest one that keeps them, since on a slope a larger one removes more of the error. `scripts/dev.sh node packages/core/tools/terrain-report.ts` prints this, with two better receivers and the difference of the heights: 1.2 m in the middle, 5 m for 95%, at most 12.5 m.

**A wrong height never becomes a climb.** Left out are heights below -500 m or above 9000 m, and places where neighbouring pixels differ by more than 100 m. The ground is not used at all when more than 5% of the points have no height, when it rises by more than 50 m and 45 degrees from one point to the next, or when it climbs more than 100 m and twice as much as the received altitudes, both with the threshold of 10 m. These limits are choices, wide enough for any way on foot that was tried. A file that is not exactly the PNG expected is refused.

**Reading the PNG** is code of our own for the one kind that the tiles are, with [fflate](https://github.com/101arrowz/fflate) (MIT, JavaScript only, no dependencies) to decompress it. A canvas can change colours, and so heights, and Hermes has none. A native module was not needed.

**Without the tiles** the screen shows the climb by GPS and says below it that this is an estimate and often much too high. It appears at once when there is no connection, and after 2 s when the service is slow; until then "Calculating…" is shown, so that a wrong number is not seen for a moment each time. Nothing else on the screen waits.

- What is missing is asked for again after 2, 4, 8 … 60 s while the screen is open, and at once when the app comes back to the front; not in the background. The new numbers then replace the old ones by themselves.
- A tile that does not exist or cannot be read is not asked for again until the recording is opened anew. The screen then shows the climb by GPS without promising more.
- At most 4 requests run at once, each for at most 20 s. A route that needs more than 100 tiles (10 MB, some 250 km) keeps the climb by GPS.

**Kept tiles.** The service names no time for which a file may be kept, but says that it was last changed in 2017. Browsers and Android's HTTP client then keep it for a tenth of its age, about a year, so a recording that was opened once has its climb without a connection too. There is no cache of our own. The one of Android holds 10 MB.

**Summaries stay as they are.** They have only distance and duration (ADR-1040), and the list shows no climb. So there are no two states to store, nothing is calculated anew, and the list loads no tiles.

**Credit.** The documentation of the tiles [asks for](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) a line for each source of the data. The note under the profile names USGS, whose data cover the United States and much of the world, and links to that page for the others.

**Privacy.** The names of the tiles tell Amazon, together with the address of the connection, where the route is, to about 3.6 km. The map tells its own server the same (ADR-1004), and more exactly. They are asked for only when a recording is opened, not while recording and not for the list. No position is sent. No error or log has a position or the name of a tile.

Rejected: the elevation service of USGS, which covers only the United States and would be sent the exact route; a longer window or a higher threshold for GPS, which lose real hills; heights by the backend, which is not online.

## What it cannot do

- **On the side of a steep slope** a few metres to the side are a few metres up or down. A level path of 1.3 km on a slope of 30 to 40 degrees shows 84 to 119 m of climb, where 3DEP has 73 m on the same way and GPS shows 16 to 65 m. This is the one case where GPS is better.
- **Bridges, tunnels, cuttings, towers and lifts:** it is the ground that counts, not the way over or through it. Small differences are not noticed.
- **On the sea** some tiles have the depth of the water.
- **Low hills** are a little lower in the tiles than in 3DEP, by a sixth of their climb.
- Outside the United States the data are often coarser. This was not compared.

## Consequences

- The climb differs from that of other programs, which use other models and thresholds.
- One more outside service without a promise: if it ends, the app shows the climb by GPS again.
- Reading a tile takes 12 to 40 ms in Node on the development host (Core i5-7260U), and 0.15 s with V8's interpreter alone (`--jitless`), which is closer to Hermes; each is a task of its own. The heights for 14,400 points take 20 ms, or 70 ms. It has not been measured on a phone.
- Tests use recorded tiles, and expected heights from 3DEP. The emulator test also opens a recording again without a connection.
