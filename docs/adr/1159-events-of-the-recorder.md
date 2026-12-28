# ADR-1159: Events that can explain a gap are kept beside the recordings, in a file of their own

- **Status:** Accepted; events of recordings in a damaged file are kept by ADR-1173
- **Date:** 2026-12-27

## Context

A recording can have gaps, and neither the app nor the raw data (ADR-1076) says why (#159). Poor reception, a setting, the system and the user all look the same afterwards.

Android's documentation, read on 2026-12-27, says:

- [`registerGnssStatusCallback`](https://developer.android.com/reference/android/location/LocationManager#registerGnssStatusCallback(android.location.GnssStatus.Callback,%20android.os.Handler)) requires `ACCESS_FINE_LOCATION`, which a recording has anyway, and nothing else. It reports only while the provider is enabled and the app is in the foreground. In the [source of Android 16](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/android16-release/services/core/java/com/android/server/location/injector/AppForegroundHelper.java) an app with a foreground service counts as such.
- [`PowerManager`](https://developer.android.com/reference/android/os/PowerManager) broadcasts changes of battery saver and doze, and `Intent` those of the [interactive state](https://developer.android.com/reference/android/content/Intent#ACTION_SCREEN_OFF), to receivers that are registered while the app runs. The mode for location (API level 28) and light doze (33) can be read.
- [`getHistoricalProcessExitReasons`](https://developer.android.com/reference/android/app/ActivityManager#getHistoricalProcessExitReasons(java.lang.String,%20int,%20int)) (30) needs no permission for the app's own processes and keeps only the most recent ones.
- [`SQLiteOpenHelper`](https://developer.android.com/reference/android/database/sqlite/SQLiteOpenHelper#onDowngrade(android.database.sqlite.SQLiteDatabase,%20int,%20int)) refuses a database whose version is newer than the app's, unless the app handles that. No released build does.
- A [`Handler`](https://developer.android.com/reference/android/os/Handler#postDelayed(java.lang.Runnable,%20long)) waits by a clock that stands still in deep sleep, so it does not wake the device.

## Decision

**A file of its own.** Events are in `events.db`, beside `recordings.db` in the directory that Android never backs up. `recordings.db` keeps its schema and its version 2. This differs from the plan in #159, a table as the next entry of `MIGRATIONS`:

- That entry would make the version 3, and every older build would refuse to open the recordings until it is updated again. With a file of its own an older build finds what it knows and ignores the rest.
- No migration runs on somebody's recordings.
- The two files have their own locks, so a fix never waits for an event to be written, and damage to one is not damage to the other.

The price is that no foreign key removes the events with their recording. The app does it after a deletion, and at the beginning of each segment for whatever is left, such as after a deletion by an older build. While a damaged file is kept, only the events of a recording that the user deletes are removed (ADR-1173). Ids of recordings are never used again (`AUTOINCREMENT`), so events cannot end up with another recording.

**What is noted**

| Kind | Value |
|---|---|
| `locationOff`, `locationOn` | |
| `storageFailed`, `storageWorks` | `late`: fixes that waited in memory and are stored now; `lost`: those that had no room there (ADR-1173) |
| `receiverStarted`, `receiverStopped` | |
| `noFix`, `fixesBack` | `lastFix`: time of the last fix as it is stored; `length` since it came or, without one, since the segment began; `slept`: how much of that the processor slept; `satellites`; `power` |
| `power` | `powerSave`, `locationMode` for battery saver, `doze`, `lightDoze`, `screenOn` |
| `processEnded` | `reason` and `status` as in [`ApplicationExitInfo`](https://developer.android.com/reference/android/app/ApplicationExitInfo), `endedAt`; `notKnown` when the system has none |
| `pause` | `source`: `button` |
| `limit` | |

`satellites` is the last report: `visible` and `used`, `meanSignal` and `bestSignal` in dB-Hz over those that are received at all, and `age` of the report. It is missing when the receiver has reported nothing. Durations are in milliseconds. What is not known is left out.

- A gap begins after 5 s without a fix. When the processor slept, the next fix can come before the timer; then both events are written at once, with the true length. A segment that waits for its first fix has a gap too.
- `power` is written at the beginning of each segment and when it changes. A change of `locationMode` alone is not broadcast and shows with the next event.
- The reason of the end is that of the first process that ended after the interrupted segment began: later ones recorded nothing.
- When a receiver runs already as a segment begins, there is no `receiverStarted`.

**A fix comes first.** The recorder stores the fix as before and then hands its time to another thread, which does everything else. No error leaves that thread. An event that cannot be written stays in memory and is tried again with the next one; it is lost if the process ends before. Commits do not wait for the disk (`synchronous = NORMAL`), so an empty battery can cost the last events, never a fix.

**Limit.** 2,000 events of a recording; the last is `limit`.

**In the raw file** they are the list `events` before the fixes, one a line: `id`, `segment`, `time`, `kind`, `value`. The list is missing where none were noted: by older builds, in the browser and in imported recordings. It is null when it could not be read, which does not keep the fixes from being shared. The file stays version 1, since nothing changes its meaning (ADR-1076). GPX files have no events.

**Privacy.** No event has a position, nor the numbers or directions of satellites, which together with the time narrow down the place. A test holds the list of fields. Events are not uploaded (ADR-1043) or logged. They do tell about the use of the phone, so the panel before sharing names them.

**Battery.** No permission, wake lock or alarm is added. Callbacks are registered only while a segment runs. The satellite report comes about once a second while the receiver is on; only the last one is kept, and it is summarised only at a gap.

**Size.** An event is 170 to 330 bytes in the raw file by calculation, so the limit is about 0.7 MB. A fix every second makes that many bytes in about an hour.

## Consequences

- Going back to a build without events costs nothing: it records without them, and the ones that exist are there again after the next update.
- A later change of `events.db` needs a version of its own. A build older than that change then records no events, and its recordings are not affected.
- Times of events come from the phone's clock, those of fixes from the satellites. `lastFix` connects the two.
- A recording that has no fix is dropped with its events.
- Not verified: how reports of satellites go on without a fix on common phones, what they say in doze, and the battery use. The emulator has no reception. These are checked by hand on a phone.
- iOS and the browser note nothing yet.
