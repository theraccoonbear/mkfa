# ADR-1114: The map of an area is kept in MapLibre's offline store, with a style of its own

- **Status:** Accepted
- **Date:** 2026-12-26

## Context

Without a signal the map shows only what was looked at recently (#114). OpenFreeMap's [terms](https://openfreemap.org/tos/) (last updated 2026-12-19, read on 2026-12-26) allow downloads for offline use that a user starts: each at most 3,000 tiles and 50 MB, with at most 4 requests at once or with MapLibre Native's own offline download at its default settings, and with a `User-Agent` that names the app. Larger areas can be several downloads, each started by the user.

Read in the sources of the versions in use (MapLibre React Native 11.5.2, MapLibre Native 13.6.1 on Android):

- MapLibre keeps offline areas in the database of its cache. A stored tile is found by the address it has in the description of the source.
- OpenFreeMap's description of its tiles names a dated address, `planet/20261220_080001_pt/…`, which changes about every week. The description may be kept for an hour. As soon as a map with a connection has fetched the next one, **none of the tiles of a kept area is found any more**, although all are there.
- A download takes a style and a description that are in the cache, however old.
- A tile that the server does not have (404) is skipped, and the download still counts as complete.
- A failed write, as with full storage, is only logged, and the download never ends.
- The `User-Agent` of MapLibre on Android begins with the application ID and version.

## Decision

**A style per kept area.** The app fetches the style and the description of the tiles, writes the dated address into the style and puts the result into MapLibre's store under a name of its own; the download is made with that. The same style is stored with the area, and the map gets it as text when the area is shown. So a kept area has the style and the tiles that it was loaded with, whatever the server has now. MapLibre React Native does not pass on the call that puts something into the store (`putResourceWithUrl`), so `modules/kept-map` does, in one function. Nothing on the server has that name: if the style were lost, tiles would be missing and the area would count as incomplete.

**When it is shown.** The map begins with the remote style, as before (ADR-1032). When that does not load or a tile fails, a kept area around the centre of the map takes its place, before the background without data. While the whole view lies inside the area, nothing more is asked for and no notice appears; a stored letter that is out of date and cannot be renewed is no gap. Where the view reaches beyond it, the notice and the new attempts of ADR-1032 apply. This is in `BaseMap`, so it holds for every screen.

**Choosing.** The screen "Offline maps", opened from the map on the first screen, keeps what its own map shows, in whole tiles of zoom 14, from zoom 5 to 14. The tiles have no more detail; closer in, MapLibre enlarges them. There is no choice of detail.

**Limits, before anything is loaded.**

- Tiles are counted as MapLibre counts them. More than 3,000 are refused.
- The size is estimated from up to 16 tiles spread over the area, whose sizes are asked for without loading them (`HEAD`), once the map has been still for 0.7 s. On 432 tiles around Devil's Lake, Madison and the Great Smoky Mountains, such an estimate of the tiles of zoom 14 was between 0.7 and 1.24 times the true size for 90% of the areas. Over 40 MB are refused, which leaves room for most of that error.
- While it loads, MapLibre reports the real size. Above 50 MB the download is stopped and removed.
- One download at a time, with MapLibre's default settings. Its limit for tiles is for another provider and has no effect here.

**The size.** Before: "about", rounded up. After: what the store has for the area. Letters for three fonts and the icons are 6.9 MB, whatever the area, and shared by all of them, so the list shows the tiles of each area and once the sum with the letters. Tiles that two areas share are counted in both. In the country a tile has 3 to 5 kB, in Madison 30 to 60 kB, in Paris 370 kB.

**What can go wrong.**

| Case | What happens |
|---|---|
| Connection lost | It says so and goes on by itself. MapLibre waits ever longer between its attempts, so the app begins them anew after 30 s without progress |
| App closed | It goes on when the app is opened the next time. In the background it goes on for as long as Android lets the app run; there is no service for it |
| Phone full | Refused when less than twice the estimate and 100 MB are free. Below 100 MB while loading it pauses, says so, and goes on when there is space, so that a recording is not put at risk |
| Tiles missing at the end | The area is listed as not complete and is not used |
| Style or tiles changed on the server | Nothing: see above. A newer map is had by deleting the area and keeping it again; the list shows the date |

**Deleting** asks first. MapLibre then treats the tiles as part of its cache, which holds 50 MB and drops the oldest. So the space is not free at once, and the place can still show for a while.

**Backups are switched off** (`allowBackup`). MapLibre's database is among the files that Android copies to the user's cloud account. It says which places were kept, and with more than 25 MB [the whole backup fails](https://developer.android.com/identity/data/autobackup). The recordings were never in it (ADR-1005); the only thing lost is the choice of units.

**Privacy.** The server sees which area is loaded, as it does for a map that is looked at. Errors are dropped without their text, which can name a tile.

**Not in the browser build, nor on iOS.** MapLibre GL JS has no offline store. iOS has no first screen with a map yet (ADR-1094). Neither shows anything about it.

**Left out:** the heights of the ground (ADR-1110). They need a store of their own, with tiles shared between areas (#116). A climb then stays the one by GPS until there is a connection.

Rejected: the remote style for the download, which works until the next week; reading the database to find the address that a download has used; a copy of all layers for each week in one style, which draws everything several times.

**Tests.** The emulator test keeps an area from a stand-in whose tiles have a dated address, letters and icons. The connection breaks during the download, the app is killed, and the download ends by itself. Then the server has another week whose tiles do not arrive, and the store has no description of the tiles any more: MapLibre would use a stored one first, and could go on asking for the first week (#170). At last there is no connection: land, letters and icons have to be drawn each time after a restart. The emulator does not draw letters, and draws icons only if their paint depends on the feature ([maplibre-native#3648](https://github.com/maplibre/maplibre-native/issues/3648)). So the stand-in's icons take their size from the letters on them: large icons show that the letters were there. That letters are readable is checked on a phone.

**Start.** MapLibre React Native asks for the kept areas from another thread than the one that sets MapLibre up. Too early, that fails or ends the app. The app's module sets MapLibre up first, and the app waits for it. If the areas still cannot be read, the app reads them again after 1 s, 2 s, 4 s and so on.

## Consequences

- Who owns the land still needs a connection. The screen says so.
- A view over two areas of different weeks shows only one of them, that around the centre.
- An area across the 180th meridian cannot be kept.
- When the map has only a weak signal, a kept area is shown as soon as one tile fails, and stays until the view leaves it.
- If OpenFreeMap changes its limits, the constants in `src/kept/area.ts` and an update of the app are needed.
- `modules/kept-map` is compiled against the version of MapLibre Native that MapLibre React Native names.
