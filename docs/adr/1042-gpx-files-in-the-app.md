# ADR-1042: GPX files are shown before they are shared or added, and an imported recording has a segment cause of its own

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

A finished recording is to leave the app as a GPX file, and a GPX file from another app is to become a recording (#42). The files going out say where somebody was and when. The files coming in are from strangers. ADR-1003 has the reader, ADR-1036 the model of sea level, ADR-1005 the store.

## Decision

**What a file keeps.** Each segment becomes a track segment, positions and times stay exact, and altitudes become elevations with `loadGeoid()`, rounded to 0.01 m. An import adds the height of sea level again. So a round trip gives the same positions and milliseconds, and altitudes within 0.005 m, half of the last decimal written.

**The points are as received,** not as judged, and the app says so before sharing. ADR-1074 has the reason.

**What it does not keep.** GPX 1.1 has no element for accuracy or speed. Extensions of our own would be read by nobody else, and `hdop` is not a distance, so both are left out, and the app says so before sharing. A file of raw data has them (ADR-1076). Also lost are the time before the first and after the last fix of a segment, why a segment began, and the sign of longitude 180.

**Gaps.** The recorder's fixes are not connected across more than 15 s (ADR-1005). In a file a gap like that begins a new track segment, or another program would draw a line there. In the other direction, many programs write a point only every 30 s or where the route bends, and a GPX track segment is by definition [connected](https://www.topografix.com/GPX/1/1/#type_trksegType). The rule of 15 s would leave such a route without a line and without a length. So imported segments have the cause `IMPORT`, and within them only a time that goes back separates. The cause is a value in a column that exists, so there is no migration. A recording has either only such segments or none.

**What becomes a recording**

| In the file | Result |
|---|---|
| Several tracks | One recording each, at most 100, all added together |
| Points without a time | Left out and counted on the screen. No time is made up |
| No point with a time | Refused: a recording needs times |
| Only routes or waypoints | Refused: they are plans and places, not a recording |
| Times that go back | Kept in the order of the file, and counted on the screen. The judgement leaves out a wrong time, or does not connect the route there (ADR-1074) |
| Times in the future | Kept, and the screen says so. The clock of this device may be the wrong one |
| No elevation | No altitude |
| Names, descriptions, links, extensions | Not read into the recording, and never shown |

**Nothing happens unseen.** Before sharing, the screen lists what the file contains: points, first and last time, elevations. Before adding, it shows the map, length, duration and the remarks of the table. A refusal gives the reason and at most a line number, never a value or a name from the file.

**Going out.** The file is in the private cache, in a directory with a random name, because Android grants access to a path: an app that was given one file could otherwise read the next one of the same name. The file name is the local time of the start. The file is removed when sharing is cancelled, ten minutes after the share sheet was opened, since the other app may read it late, and otherwise when the app starts the next time.

**Coming in.** Android offers the app for GPX files under "Open with" and "Share". `application/xml`, `text/xml` and `application/octet-stream` are included, because many apps do not know the type of GPX; the app is therefore also offered for other files, and refuses them. Only `content:` addresses are read, by a reader of our own (`ForeignFile.kt`) that stops at 32 MB whatever size the other app names. `expo-file-system` cannot read a stream without a size, and `expo-sharing` would copy a file without a limit, so from it only the address is taken. Parsing runs in turns of about 40 ms with progress on the screen, and can be cancelled.

**Storing** is one transaction in Kotlin (`add`). Its fixes come as one list per number, not as an object each. A running recording waits for the commit on the recorder's own thread, and its fixes are stored after it.

**Dependencies**, all from Expo, MIT, in the versions that Expo SDK 58 names:

| Package | For | Instead of |
|---|---|---|
| `expo-sharing` 58.0 | Share sheet, and files that are shared with the app | A file provider and an activity of our own |
| `expo-document-picker` 58.0 | Choosing a file | The same on two platforms by hand |
| `expo-file-system` 58.0 | Writing the export page by page | Already installed as a part of `expo` |

**Browser build.** The export is a download, the import adds to the recordings in the browser (ADR-1059), or to the list in memory where nothing can be recorded. The file is sent nowhere, and the screen says so.

**iOS** has no recorder before M6. Sharing, choosing and "Open with" use the same code, but only the made-up recordings can be shared, and what is added is gone when the app is closed; the screen says so. Receiving through the share sheet needs an extension with an app group, and so an Apple account; it is off.

## Consequences

- A recording with gaps comes back from a file with more segments, and lost signal then counts as a pause: the duration is shorter by the gaps.
- The server and apps from before this change do not know the cause `IMPORT`. #44 has to deploy the server first (ADR-1043).
- A file of more than 32 MB, about 270,000 points, is refused.
- Android may deliver a file again when the app is opened from the list of recent apps after it was ended. That shows the preview again and adds nothing.
- On the emulator of the CI (2 cores), from the choice in the other app: 14,400 points were on the screen after 3.2 s and 100,000 after 11.1 s, with progress shown. Storing them and showing the recording took another 1.2 s and 3.7 s.
- In headless Chromium on a 4-core host, a file of 14,400 points (1.7 MB) was on the screen after 0.8 s and one of 100,000 (11.9 MB) after 2.5 s.
