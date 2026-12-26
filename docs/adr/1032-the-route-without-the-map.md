# ADR-1032: Without the tile server the route is drawn on a style of the app's own

- **Status:** Accepted; a kept map comes before the plain style, by ADR-1114
- **Date:** 2026-12-24

## Context

Outdoors there is often no signal, and the route matters more than the map under it. MapLibre needs a style before it draws anything, and the style comes from the tile server (ADR-1004). What happens without one, read in the sources of the versions in use (MapLibre React Native 11.5.2; MapLibre Native 13.6.1 on Android and 6.31.0 on iOS; MapLibre GL JS 6.23.1):

| Case | Android, iOS | Web |
|---|---|---|
| No style | Sources and layers wait until a style has loaded, so there is no route | The same, and the style is asked for once |
| Android knows that it is offline | The request is scheduled with an infinite delay: no error is reported | – |
| Style in the cache | Used even when it has expired; tiles seen before show. The failed renewal is reported like a missing style | The browser's cache decides |
| Style without its tiles | The route shows. A failed tile is not asked for again while it stays in view | The same |
| Slow server | Nothing until a time limit of 10 s for each step on Android, 30 s in all on iOS | Nothing until the browser gives up; the route also waited for the first tiles |

MapLibre Native reports failed tiles only in its log.

## Decision

- The map starts with the remote style, so a cached one is used. If it fails, or has not loaded after 5 s, the map gets a style with a background and nothing else, and draws the route on it.
- The app then asks for the remote style itself after 2, 4, 8 … 30 s, counted from the start of the request before, and gives the answer to the map as text. The change takes no request, so the route is not gone while one runs, and the camera is not touched.
- After a failed tile or tile description the map keeps what it has. The style is asked for in the same way and set again with new names for its sources, because MapLibre keeps the tiles, also the failed ones, of a source whose name and description are unchanged.
- In the browser the change from one style to the next applies only the differences (`setStyle` in `browserMap.ts`). A style that is built anew loads the route again too, and the map was shown without it for some 30 to 120 ms at each change.
- In the background nothing is asked for. On return to the app the first request follows at once. On Android `setConnected` tells MapLibre the same; it also replaces MapLibre's own view of the network, so that requests fail and are reported when the phone is offline.
- One line above the credit says that the map, or a part of it, is not available. It is announced once, also when a second screen with a map opens. On the recorder the numbers, this line and the credit follow one another instead of each having a fixed distance from an edge, and the map is at least as high as they are. When large text leaves too little room, the panel below scrolls, with its buttons first (#56).
- The credit is hidden only while every map on the screen has the style without data. Whether tiles from the cache show is not known, so a map with gaps keeps it.

Rejected: starting with the plain style and changing to the remote URL, which loses the cached map or removes the route during the request; bundled map data, which is M6.

**Tests.** The web test, the simulator check (ADR-1006) and the emulator test (ADR-1005) run without a network and look for the colour of the route line. Then a stand-in for the tile server (`apps/mobile/e2e/stand-in.mts`) starts, and its tiles must appear under a route that has not moved.

## Consequences

- After the signal returns, the map can take up to half a minute to appear, and as much again if an answer takes longer than 20 s; opening the app again is quicker.
- MapLibre keeps the style for later only when it has loaded it itself, at the start of the app. After a start without a signal, the next start without one shows the plain style again, even if the map appeared in between.
- When the style answers but tiles keep failing, the tiles that are there are drawn anew at each attempt, at most every 30 s.
- On Android a style that replaces one that never loaded makes the library lose the layers. The map view is created anew in that case, before anything was visible.
- Recognising failed tiles depends on the wording of MapLibre's log. An update that changes it takes away the notice and the new attempt for tiles, not the route.
- iOS may answer the request from its own cache without a network. The app then sets the style again to no effect.
