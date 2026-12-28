# ADR-1005: Android recorder on the platform's GPS provider, restarted by the system, honest about gaps

- **Status:** Accepted; events that explain gaps are kept in a second file by ADR-1159; a damaged database is put aside instead of deleted by ADR-1173
- **Date:** 2026-12-24

## Context

ADR-0001 asks for a native recorder that stores each fix before JavaScript sees it. The app targets Android 16 (API level 36) and runs from Android 7 (24). Android's documentation, read on 2026-12-24, says:

- A `location` foreground service needs its type and the permission `FOREGROUND_SERVICE_LOCATION` in the manifest, the location permission at run time, and location switched on. It cannot be created while the app is in the background, unless the app holds `ACCESS_BACKGROUND_LOCATION` ([service types](https://developer.android.com/develop/background-work/services/fgs/service-types#location), [starting from the background](https://developer.android.com/develop/background-work/services/fgs/restrictions-bg-start#wiu-restrictions)). The documented time limits are for `dataSync` and `mediaProcessing` ([Android 15](https://developer.android.com/about/versions/15/behavior-changes-15)).
- A foreground service must have a notification, but it runs without `POST_NOTIFICATIONS`: the user then sees it only in the Task Manager ([notification permission](https://developer.android.com/develop/ui/views/notifications/notification-permission)).
- The precise location has to be requested together with the approximate one, and the user may grant only the latter ([location permissions](https://developer.android.com/develop/sensors-and-location/location/permissions/runtime)).
- Stopping an app in the Task Manager ends its process without a callback ([user stopping](https://developer.android.com/develop/background-work/services/fgs/handle-user-stopping)).

## Decision

**Provider.** `GPS_PROVIDER` of the platform's `LocationManager`, one fix a second, no batching. It needs no Google Play services. Its times are guaranteed to come from the satellites' clock ([`getTime`](https://developer.android.com/reference/android/location/Location#getTime())), and it does not mix in Wi-Fi and cell positions as a fused provider may, so what is stored is what the receiver measured. A device without a receiver cannot record and says so.

**Service.** It lives exactly as long as a running segment. A pause ends it, since a paused recording is only a row in the database. It writes on its own thread, inside the location callback: the system holds a wake lock until the callback returns ([`LocationProviderManager`](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/android16-release/services/core/java/com/android/server/location/provider/LocationProviderManager.java)), so the recorder takes none of its own.

**After a kill** the system restarts the service (`START_STICKY`) and recording goes on in a new segment. If it is not allowed to, a notification says that the recording was interrupted.

**No background location and no start at boot.** A recording starts only from the visible app. After a reboot, a stop in the Task Manager or a failed restart, the app shows the recording as interrupted and offers to resume or stop it. It never claims to record on the word of the database alone: the service has to be alive in the same process.

**Storage.** SQLite in Kotlin: `recording`, `segment` and `fix`, one commit per fix, write-ahead log with `synchronous = FULL`, so that a dead battery costs at most the fix being written. The version is SQLite's `user_version`, and each entry of `MIGRATIONS` raises it by one. At most one recording is unfinished, which an index enforces. A recording without a single fix is dropped when it is stopped. What can explain a gap is noted in a second file, so that this one keeps its version (ADR-1159). A fix that cannot be stored waits in memory, and a damaged file is kept beside a new one (ADR-1173).

**Fields.** Time, position, accuracy and altitude as in `Point`, and:

- speed and its accuracy: the receiver may measure speed more accurately than positions give it ([`getSpeed`](https://developer.android.com/reference/android/location/Location#getSpeed())), which moving time and pace (ADR-1002) can use later;
- the accuracy of the altitude, which the threshold for climbs depends on.

Altitude is in metres above the WGS84 ellipsoid, not sea level. The difference follows from the position, so nothing is lost. Fixes are not filtered.

**A fix from before the segment** is not stored (#75), as in the browser (ADR-1059). It is recognised by [`getElapsedRealtimeNanos`](https://developer.android.com/reference/android/location/Location#getElapsedRealtimeNanos()), not by its time, which comes from another clock than the start of the segment. Android 16 hands a new listener an old location only for intervals of [more than 30 s](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/android16-release/services/core/java/com/android/server/location/provider/LocationProviderManager.java), so this is a precaution against a fix on its way at Start and against other versions.

**Gaps.** A pause and an interruption each begin a new segment. Within a segment, `extendTrack` in `packages/core` cuts where two fixes are more than 15 s apart, the window of ADR-1002. Nothing is drawn or counted between the pieces. This differs from ADR-1002, where a gap is a straight line: that rule stays for a route given as one list of points, whose sampling is unknown. Elapsed time leaves pauses out and counts interruptions.

**Permissions** are requested when a recording starts, after a sentence that says why. Approximate location is refused, because it is useless for a route. A refused notification does not stop a recording; the app mentions it. `blockedPermissions` in `app.json` removes the permissions of the template that nothing uses.

**Privacy.** The database is in the no-backup directory, which Android leaves out of cloud backup and of transfers to a new device ([Auto Backup](https://developer.android.com/identity/data/autobackup)). No code logs a position or puts one in an error: the store avoids `SQLiteDatabase.insert()`, which logs the values when it fails, and the app shows errors without their text. Recordings are not sent anywhere. The map does request tiles for the area it shows, which tells OpenFreeMap and Cloudflare roughly where that is (ADR-1004).

**Interface.** `modules/recorder/src/types.ts` names nothing of Android, so that a Swift module (M6) can implement it. JavaScript polls once a second while the app is in front. Where there is no native module, a stand-in has `available: false`; the web build always uses it.

**Tests.** `make recorder-test` runs the release app on an emulator with plain Android 16, without Google's services, in a pinned image, and compares the database with the track that was fed. The container has no network; the map is checked without one and with a stand-in for the tile server (ADR-1032). GitHub's runners have KVM, so CI runs it too, in two jobs at the same time: `recorder.e2e.mts`, and all other files (#203).

## Consequences

- The first fix can take a while, and indoors there may be none.
- Until sync (M4), recordings are lost with the phone, unless they were shared before. When the app is uninstalled, Android 10 and later offers to keep its data ([`hasFragileUserData`](https://developer.android.com/reference/android/R.attr#hasFragileUserData), #108), and the app installed again has the recordings. The box is not ticked by itself; whoever leaves it so loses them. Kept data belongs to the app's signing key: an app signed with another key cannot be installed until they are removed.
- An interruption is only as short as the system's restart delay, and some vendors do not restart services at all.
- Mock locations take neither the wake lock nor the radio, so accuracy, battery use and sleep are checked by hand on a phone.
- Older Android versions than 16 are not tested.
