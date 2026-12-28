# ADR-1139: Map symbols are images, except the current position, which is drawn as circles

- **Status:** Accepted; the cone for the direction that the phone faces is a shape, by ADR-1165
- **Date:** 2026-12-27

This is the second ADR of #138, whose own number is taken by ADR-1138. 139 is a pull request, so no issue claims this number.

## Context

The brand kit has five map symbols (#138): a circle for the current position, a triangle for the start, a square for the end, a diamond for a corrected GPS point and a cross for one that was left out. The map drew circles only. MapLibre has a layer for circles and none for the other shapes. They need an image in a symbol layer, a character of a font, or polygons calculated anew at each zoom.

## Decision

**Start, end, corrected and left out are images in symbol layers.** `make symbols` splits the kit's sheet and makes both forms from it: PNGs at 1x, 2x and 3x for MapLibre Native, which takes the one for the screen, and the SVG text for the browser, which draws it at the density of the screen. In the browser MapLibre asks for an image that its style lacks, so the symbols also come back when a style is built anew. They are not SDF images: those have one colour, and the symbols have up to three.

**The current position is two circle layers**, with the radii and colours of the kit's symbol. MapLibre fades an image in where it is new (read in the source of MapLibre GL JS 6.23.1), so a position that moves each second would flicker. A circle needs no image and does not fade.

**The last point is the position while recording, and the end afterwards.** Before, it was a dot in the colour of the route in both cases. The start is not marked while there is only one point. Where a route comes back to its start, the end lies on it.

**Symbols never give way and never push a label away** (`icon-allow-overlap`, `icon-ignore-placement`), as the circles did.

**Start and end have the kit's size, 24 dp; corrected and left-out points have 0.6 of it.** There can be one of those each second. The cross is then about 10 dp wide and the diamond 13 dp; the dots were 12 and 10 dp. The text beside the switch names them with × and ◆.

**In the browser the images have a source of their own.** A tile of a source is shown only once its images are there, and those can wait for the sprite of the map style. The route does not wait (ADR-1032).

**On phones each layer names the neighbour that it lies above or below.** MapLibre React Native adds layers where they come, at the top. A line is added when a route gets its second point, after the symbols; and when a style replaces another, Android adds all sources again in the order of a hash table. The line then lay on the position. The sources that others refer to are there even if empty. In the browser the order is fixed already.

The names form one chain from the bottom: the parcels, the followed route, the rings at gaps, the symbols, the cone and the position. Only the lowest layer of the parcels names none. The lines of the route, as many as there are at the moment, name the rings above them. The parcels cannot name the layer above them in the same way: what is added last directly below the rings lies above every line that is there already. Without a name they came to lie on the route, the symbols and the position (#156).

Rejected: characters of a font, which need glyphs from the tile server and so a network; polygons, which would have to be calculated for each zoom; circles in other colours, which are not told apart without colours.

## Contrast

Calculated by the formula of WCAG 2.2 from the colours of OpenFreeMap's Liberty style as served on 2026-12-27, with its opacities over its background. 3:1 is what WCAG asks of graphics.

| Ground | Near-black edge | White edge |
|---|---|---|
| Background | 14.10 | 1.09 |
| Without tiles (Topo Paper) | 13.42 | 1.15 |
| Residential, from zoom 12 | 13.17 | 1.17 |
| Wood | 12.92 | 1.19 |
| Park | 12.58 | 1.23 |
| Grass | 12.54 | 1.23 |
| Wood in a park | 11.90 | 1.30 |
| Building | 10.99 | 1.40 |
| Water | 8.21 | 1.88 |
| Motorway, from zoom 6 | 10.46 | 1.47 |
| Edge of a main road | 7.81 | 1.98 |
| Railway | 8.04 | 1.92 |
| State boundary, a thin line | 2.76 | 5.60 |
| Parcel over wood in a park | 10.28 | 1.50 |
| Parcel over water | 7.18 | 2.15 |
| Route line | 3.34 | 4.62 |
| Followed line | 2.53 | 6.09 |
| Parcel line | 1.00 | 15.43 |

Every symbol has a near-black and a white part around or beside each other, so one of the two has at least 4.62:1 on each of these. The colours inside lie on white:

| Symbol | Colour | On white |
|---|---|---|
| Current position | Public Land Blue | 6.09 |
| Start | Raspberry | 7.21 |
| End | Near-Black | 15.43 |
| Corrected | Bright Raspberry | 4.62 |
| Left out | Gray | 8.18 |

Without their edges the colours would not do: on water Bright Raspberry has 2.46, and on the route line Raspberry has 1.56 and Gray 1.77.

## Consequences

- The shapes differ, so the symbols can be told apart without colours.
- The emulator of the tests now draws with SwiftShader behind ANGLE (`-gpu swangle`). With the emulator's own GL on SwiftShader, MapLibre drew none of these icons, whether they came from a file of the app or as data, and nothing was logged. That is known of emulators ([maplibre-native#3648](https://github.com/maplibre/maplibre-native/issues/3648)); an icon whose paint depends on the feature is drawn there (ADR-1114). With ANGLE the same build drew all of them, and a dashed line, which ADR-1119 had found missing. The test for GPX files now looks for the start, the end and the corrected points in the picture.
- The symbols are not tested on iOS: the simulator check shows the example route only, which has none.
- At 0.6 the edges of the small symbols are about half a dp wide. The calculation says nothing about how well that is seen in sunlight; it needs a look on a phone.
- When a style replaces another on a phone, the line can come back a moment before the start: MapLibre React Native puts an empty image in its place while it loads the real one. Until then the beginning of the line, which the start covers, can be seen. The tests on the emulator measure a line only with its start (#182).
- On a loop the start is hidden under the end.
- A change of the kit's sheet needs `make symbols`; the radii of the position are written by hand and a test compares them with the sheet.
- `make symbols` needs the network once, for the rasteriser, as `make brand` does (ADR-1138).
