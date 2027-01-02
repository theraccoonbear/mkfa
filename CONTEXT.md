# mkfa: context

A route tracker for iOS and Android that also answers "is this public land?" and "who owns this?" for a point on the map.

## Map

| Path | What |
|---|---|
| `packages/core` | Route logic shared by app and backend; no I/O |
| `packages/core/src/land` | Adapters of the land sources and the lookup, for backend and browser, with `fetch` passed in (ADR-1058) |
| `packages/core/src/terrain` | Height of the ground from terrain tiles (ADR-1110) |
| `packages/core/tools/places` | Makes the files of places in `apps/mobile/assets/places` from Overture Maps and OpenStreetMap (ADR-1208) |
| `packages/core/src/saved-places` | Reads the lists of saved places from a Google Takeout export (ADR-1207), the text of a place shared from Google Maps (ADR-1215) and the named places that the map draws (ADR-1219), and finds the kind and position of a place by its name in data passed in (ADR-1208, ADR-1209) |
| `apps/mobile` | The app: Expo, React Native, MapLibre (ADR-1004), and its browser build (ADR-1010) |
| `apps/mobile/modules/recorder` | The recorder: Kotlin module (ADR-1005) with its events (ADR-1159) and the store of saved places (ADR-1210), and the panel that takes a shared place (ADR-1215), the one for the browser (ADR-1059), their TypeScript interface and the stand-in for platforms without one |
| `apps/mobile/src/land` | First screen in the browser and on Android: the map, and whether a place is public land and who owns it (ADR-1058, ADR-1094); the parcel around the position while recording (ADR-1083) |
| `apps/mobile/src/kept` | Maps kept for use without a signal, on Android: the screen, the limits and the download (ADR-1114) |
| `apps/mobile/modules/kept-map` | Kotlin module that puts the style of a kept map into MapLibre's store (ADR-1114) |
| `apps/mobile/src/facing` | Which way the phone faces, as a cone at the position and in words, on Android (ADR-1165) |
| `apps/mobile/modules/compass` | Kotlin module for the compass and the declination (ADR-1165) |
| `apps/mobile/src/about` | The About screen: name, build, notice, credits and links (ADR-1174) |
| `apps/mobile/src/history` | List of recordings, their summaries, the statistics of one (ADR-1041), and made-up examples (ADR-1040, ADR-1059) |
| `apps/mobile/src/follow` | Following the route of a recording while another one is made (ADR-1119) |
| `apps/mobile/src/gpx` | Sharing a recording as a GPX file or as raw data (ADR-1076), and opening a GPX file (ADR-1042) |
| `apps/mobile/src/places` | Saved places, on Android: the lists, opening an export (ADR-1210), saving from the map (ADR-1219), looking up the kinds, correcting places (ADR-1213), crossing lists with them (ADR-1211), and the result on the map (ADR-1212) |
| `apps/mobile/e2e` | Tests of the recorder, the history, GPX files, the map, the land lookup, the climb, the offline maps, the saved places and sharing on an emulator, and the stand-ins for the tile servers and the land services that the tests of all platforms use |
| `server` | Fastify backend, its image and SQL migrations (ADR-1007) |
| `compose.yaml` | The backend with PostGIS, for development and as the reference deployment |
| `docker/android` | Android toolchain image |
| `docker/emulator` | The same with an emulator |
| `tools/ios` | Versions of the iOS toolchain (ADR-1006) |
| `tools/brand` | Renders the app's PNG icons and launch image from the brand SVGs (ADR-1138) |
| `apps/mobile/assets` | Those PNGs, committed; `places` has the files of places with their licences (ADR-1208) |
| `scripts` | Container engine (ADR-1128), image pulls, dev and Android containers, iOS build and simulator check, compose, stack test, merge, CI gate, web test, Pages site and comments, ADR index, worktree cleanup |
| `docs/adr` | Decisions |
| `assets/brand` | The brand kit's SVG sources, colours and spec, origin and licence (#138) |

## Vocabulary

- **Point**: one GPS fix: position, time, and accuracy or altitude when known.
- **Altitude**: metres above the WGS84 ellipsoid, as recorded and stored. **Elevation**: metres above sea level, as shown and as in GPX files (ADR-1036).
- **Ground**: the height of the terrain under the judged route, from tiles; climb, descent and the profile use it, or the altitudes by GPS while it is not there (ADR-1110).
- **Judgement**: whether a fix is kept, moved to an estimated position or left out, and why. Calculated from the stored fixes, which never change (ADR-1074). The **judged route** is what is drawn and calculated with, smoothed (ADR-1099); files hold the received points. When most fixes are left out and nowhere 5 minutes are a route, it is **not reliable**, and the points are shown as received (ADR-1178).
- **KFA** (Key Facilitated Ablation): the name of the **Judgement** as a whole, with the **judged route** it gives. Ablation takes implausible fixes out of use, leaving them out or moving them to an estimated position; the key that facilitates it is the plausible fixes, chosen together, against which the others are judged (ADR-1166). A **run** is a row of fixes taken out because nobody on foot was there; the card on the screen of a recording tells of the fastest one (ADR-1153).
- **Fast stretch**: a part of a recording that was not made on foot, by the speed of the positions and the measured speed together. A recording without a part on foot is **not made on foot**: it is shown as received, without KFA. One with both is divided: each **part on foot** is judged alone and has the numbers, and each **ride** is shown as received beside them. What the user says about a recording, its **choice**, is before what was found (ADR-1168).
- **Route**: the ordered points of one recording. Private by default.
- **Followed route**: the judged route of a finished recording, of its parts on foot only, shown under the one being recorded. **Progress** is the distance left along it, or the distance to it for who is off it (ADR-1119).
- **Facing**: where the phone points, by its compass, from true north. Not the direction of travel, and never stored (ADR-1165).
- **Recorder**: the native module that writes points to on-device storage (ADR-0001, ADR-1005), or what does it in the browser while the page is open (ADR-1059).
- **Event**: something the Android recorder notes beside the fixes because it can explain a gap, such as lost reception, battery saver or a killed process. Never has a position; leaves the device only in raw data (ADR-1159).
- **Segment**: a part of a recording between start, pause, resume and interruptions. A recording is **interrupted** when it is unfinished but nothing is being recorded. An imported recording has the track segments of its file (ADR-1042).
- **Gap**: more than 15 s without a position within a segment. It is not a pause: its time is in the duration, but nothing is drawn or counted across it (ADR-1160).
- **Stretch**: fixes of one segment without a gap of more than 15 s, or of any length when imported; only these are drawn and measured.
- **Summary**: distance and duration of a finished recording, calculated in TypeScript and stored beside it with the version of the calculation (ADR-1040).
- **Piece**: up to 1000 consecutive fixes of a recording, the unit of upload and download (ADR-1043).
- **Account**: what recordings belong to. Has one or more identities, and nothing else about the person (ADR-1014).
- **Identity**: a sign-in provider and its id for the user. Belongs to one account.
- **Damaged file**: a database of recordings that SQLite can no longer read, put aside under another name and never deleted; a new one takes its place (ADR-1173).
- **Kept map**: the map of an area that the user has loaded for use without a signal, with the style and the tiles of that day (ADR-1114). "Offline map" on the screen.
- **Outline**: where a parcel ends, as parts with holes, generalised by the source to about a metre (ADR-1078).
- **Withheld**: an owner name that the source says it holds back, such as Wisconsin's "NOT AVAILABLE"; shown as not published by the county. A blank name, or a placeholder such as "UNKNOWN OWNER", is not known, not withheld (ADR-1135).
- **Source**: an outside GIS service, reached only through its adapter in `packages/core/src/land`: PAD-US, the parcels of Wisconsin, of the seven Minnesota metro counties, and of 31 more Minnesota counties from MnGeo's compilation (ADR-0002, ADR-1008, ADR-1019, ADR-1133). The browser build and the Android app ask them directly while the backend is not online (ADR-1058, ADR-1094).
- **Saved list**: a list of a Google Maps user, as one CSV file of a Google Takeout export. Personal data: real ones are never in issues, tests or logs (#206).
- **Entry**: one row of a saved list. It is a **saved place**, something else such as a web page, or cannot be told, and is then shown as such (ADR-1207).
- **Membership**: a saved place in one list, with its note and where it came from: an export, sharing (ADR-1215) or mkfa's own map (ADR-1219). A later export removes only what came from one (ADR-1210).
- **Fact**: what one source knows about a saved place, such as its exact position. What the user says is a **correction**, kept apart (ADR-1210) and laid over the facts when they are read (ADR-1213).
- **Position hint**: a position near a saved place, decoded from the id in its address. Undocumented, and can be wrong; it narrows a search and is never shown or stored as the position (ADR-1207).
- **Kind**: what a saved place can be filtered by, such as restaurant or hike. A place can have several (ADR-1208).
- **Match**: the place of the data that a saved place is taken for, with a confidence. Below the limit it is a **suggestion**, which counts for nothing until the user confirms it (ADR-1209).
- **Covered area**: the states that the place data is for. Outside of it a place is "outside", not "no match" (ADR-1208).

## Milestones

- **M1** repository, CI, shared route math
- **M2** Android recording that survives a locked screen, lost signal and app restarts
- **M3** history, stats, splits, auto-pause, GPX import and export
- **M4** backend as a container image with a compose stack (ADR-0004), accounts, offline-first sync
- **M5** land and owner lookup, map overlay
- **M6** iOS on devices, offline maps
- **M7** saved places from Google Maps, crossed with kinds of places (#206)
