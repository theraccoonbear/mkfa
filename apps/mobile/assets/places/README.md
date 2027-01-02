# Place data

Names, kinds and positions of places in Minnesota and Wisconsin, in which mkfa looks up saved places (ADR-1208). **The MIT licence of the code does not cover these files.** `make places` makes them, with the sources pinned in `packages/core/tools/places/build.ts`; the format is described in `packages/core/src/saved-places/place-file.ts`.

On Android the whole directory is part of the app, and the About screen shows the licence texts. Those of the ODbL and CC0 are the ones of the [SPDX License List](https://github.com/spdx/license-list-data) 3.27.0.

## `outdoors.places`

Places to hike, parks, water and camping. Made from OpenStreetMap as of 2026-12-30.

**© OpenStreetMap contributors**, available under the [Open Database License 1.0](ODbL-1.0.txt); see <https://www.openstreetmap.org/copyright>. This file is a derivative database and is offered under the same licence. The data came by way of [Layercake of OpenStreetMap US](https://layercake.openstreetmap.us) and the [Overpass API](https://overpass-api.de).

## `businesses.places`

All other kinds. Made from the places of [Overture Maps](https://overturemaps.org), release 2026-12-16.0, with these [sources](https://docs.overturemaps.org/attribution/):

| Source | Licence |
|---|---|
| Meta, Microsoft, PinMeTo, Krick, RenderSEO, DAC, BrightQuery, Birdeye, Uberall, OpenTravel Alliance | [CDLA Permissive 2.0](CDLA-Permissive-2.0.txt) |
| Foursquare, Copyright 2024 Foursquare Labs, Inc. All rights reserved | [Apache 2.0](Apache-2.0.txt), with its [notice](FOURSQUARE-NOTICE.txt), which also says what was changed |
| AllThePlaces | [CC0 1.0](CC0-1.0.txt) |

## Outlines of the states

Both files hold the simplified outlines of the covered states from the cartographic boundary files of the US Census Bureau (2024), which are in the public domain.
