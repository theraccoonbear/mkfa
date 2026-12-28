# ADR-1076: Raw data leave the app as one JSON file with every stored fix unchanged

- **Status:** Accepted; with the events of the recorder by ADR-1159
- **Date:** 2026-12-25

## Context

GPX has no element for accuracy or speed (ADR-1042). Finding out why positions are wrong needs them for every fix, exactly as received (#76, #74).

## Decision

Beside GPX there is a second choice, raw data: a JSON file, made and handed over like the GPX file of ADR-1042, in a private place and shown before it is shared.

| Field | |
|---|---|
| `format`, `version` | `mkfa-recording` and 1. The number is raised when a field changes its meaning or goes |
| `app` | `version`, and the `commit` that was built, or null when the build was not told; `-dirty` marks changes that were not committed |
| `system` | The user agent of the browser, or the platform and its version: on Android the API level |
| `startedAt`, `endedAt` | Of the recording |
| `segments` | `id`, `cause`, `startedAt`, `endedAt`, with the causes of ADR-1043; `endedAt` is null when the segment was cut off |
| `events` | What the recorder noted that can explain a gap, one per line: `id`, `segment`, `time`, `kind`, `value` (ADR-1159). Missing when nothing was noted, null when it could not be read |
| `fixes` | One per line, in the order they came: `id`, `segment`, `time`, `lat`, `lon`, `accuracy`, `altitude`, `altitudeAccuracy`, `speed`, `speedAccuracy` |

Times are Unix times in milliseconds, accuracies and altitudes metres, speeds metres per second. Altitudes are above the ellipsoid (ADR-1036). What the receiver did not give is left out. Numbers have as many digits as it takes to read the same double again; only the sign of zero is lost.

**Segments and times are as in ADR-1043, fixes are not.** One list per field is smaller, but a fix can then not be read or searched for as a line, and the file is for looking into a single walk. Each fix names its segment, so the segments need no counts and the file can be written in one pass.

**No distance, duration or judgement.** They are calculated from the fixes and change with the calculation.

**The commit** comes from the Makefile through `EXPO_PUBLIC_MKFA_COMMIT`, without a dependency. For a pull request CI builds the merge with `main`, and that commit is the one named.

## Consequences

- Nothing reads the file back into the app yet.
- iOS builds do not go through the Makefile, so their `commit` is null.
- CI uses an APK again when nothing it is built from has changed; its `commit` is then an older one with the same app.
- The bridge of the Android recorder now also passes the cause of each segment.
