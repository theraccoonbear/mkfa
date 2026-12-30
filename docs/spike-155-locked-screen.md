# Spike for #155: alerts with the screen locked

A throwaway. The branch is never merged, and the test build is not the app.

## The test build

"mkfa spike" (`io.github.theraccoonbear.mkfa.spike`) installs beside mkfa and has its own, empty storage. It asks for no permission that mkfa does not ask for. Its second icon, **Alert spike**, is the whole test.

It records like mkfa does, with the same recorder service. That service also holds a grid of 50 m squares around the first position, compares each position with it, and makes a sound when the position is past a line by more than its accuracy. No parcel data, map or position leaves the phone. The only request is for the description of the Wisconsin parcel layer, which carries no position: at the start and every 2 minutes.

Three kinds of sound take turns:

| Kind | Sound | How it is played |
|---|---|---|
| A | two beeps | by the service, as navigation guidance |
| B | three beeps | by the service, as a notification sound |
| C | the phone's notification sound | by a notification channel |

## The walk, about 15 minutes

On foot, somewhere open with a way to walk straight and back. Run no other recording app: one can keep the receiver awake and hide what the test is for. Media and notification volume about half, ringer on, Do Not Disturb and battery saver off, phone unplugged.

1. Install `mkfa-release.apk` from the artifact `mkfa-alert-spike-apk` over the earlier test build. Do not uninstall first: that removes the earlier logs.
2. Open **Alert spike**, allow location and notifications, press **Start walk** and wait for "GRID ... squares held".
3. Lock the screen. **Walk 5 minutes**, then **stand 2 minutes**. Note which sounds you hear.
4. Set the ringer to silent and **walk back 3 minutes**, screen locked.
5. Ringer on, battery saver on: **walk 3 minutes**. Then battery saver off, Do Not Disturb on: **walk 2 minutes**.
6. Do Not Disturb off, **Stop walk**, then **Share log** and send the file, with what you heard.

Each walk has its own log, and nothing deletes one. **Choose walk** shows an earlier one, also that of the earlier build, for **Share log** or **Copy log**.

## What to look for

The summary stands at the top of the screen.

- **Alerts:** about one per 35 to 50 m walked (more when walking diagonally across the grid), nearly all "with the screen off".
- **Position to sound:** from the moment the receiver measured the position to the start of a beep (kinds A and B). Proposed for "go": median under 3 s and nothing over 10 s. A Bluetooth headset adds a delay that is not measured. A "sound" time means that the phone's mixer took the sound, not that it could be heard: only your ears tell that.
- **Longest gap between positions:** 5 s or less means that positions kept coming.
- **Loads:** all "ok" means that the next area can be loaded with the screen locked. A failure, with "screen off" in its line, means that it has to be loaded beforehand or needs a wake lock.
- **What you heard** against what the log lists, for each part of the walk.
- **Restarts:** 0 is expected. Any other number means that the phone ended the app and started it again.
- **Last line written:** if the log stops before the walk ends, the phone stopped the app. That time answers how long it keeps working.

In the log, "past the line" is how far beyond the line the alert came. That distance divided by your speed is delay too, on top of "position to sound", and comes from the accuracy of the receiver, not from the app.

## Settled without a phone

From Android's documentation, read on 2026-12-28.

- **The service may go on using the location** with the screen locked, without background location, because it starts while the app is visible ([restrictions on starting from the background](https://developer.android.com/develop/background-work/services/fgs/restrictions-bg-start), [service types](https://developer.android.com/develop/background-work/services/fgs/service-types), ADR-1005).
- **Audio focus:** an app that targets Android 15 or later, as this one does (36), has to be the top app or run a foreground service ([Android 15](https://developer.android.com/about/versions/15/behavior-changes-15)). The recorder service is one.
- **Android 17** lets background audio through only with a foreground service, and, for apps that target 37, only one with while-in-use capability; refused calls to play fail silently ([background audio](https://developer.android.com/about/versions/17/changes/bg-audio)). Inference, not tested: a service that the system restarted by itself may lack that capability, so alerts after a restart would need checking before the app targets 37.
- **Doze** is for a device that is unplugged, stationary and has its screen off, and it suspends network access and ignores wake locks ([Doze](https://developer.android.com/training/monitoring-device-state/doze-standby)). A walker moves. A lighter idle mode begins a short time after the screen goes off and batches jobs, syncs and networking ([`isDeviceLightIdleMode`](https://developer.android.com/reference/android/os/PowerManager)). The [power details](https://developer.android.com/topic/performance/power/power-details) list no network restriction for an app with a foreground service, and a restriction for a dozing device; which applies here is left to the test.
- **Battery saver** may switch the satellite receiver off while the screen is off, depending on the phone's [location mode](https://developer.android.com/reference/android/os/PowerManager). The app can read the mode (`getLocationPowerSaveMode`) and would have to say that alerts are paused.
- **Notification channels** cannot change their sound after they are created ([channels](https://developer.android.com/develop/ui/views/notifications/channels)). A replaceable sound set therefore means audio played by the service, or a channel per set.
- **No wake lock.** The app holds no permission for one. The system holds one while the location callback runs (ADR-1005), so the comparison and the start of the sound belong inside it. A load runs outside it, which is what the walk tests.

Not covered by the spike: the plausibility check that #155 asks for (ADR-1074) is TypeScript, and the service uses only the accuracy. The alert feature would have to port it to Kotlin or keep JavaScript running.

## Shown on the CI emulator

Android 16 (API 36), the release build, a computed walk fed as mock locations, run 52283467552 of the pull request. In every row the alerts were exactly those that the distance walked calls for.

| State, as the device reported it | Alerts | Loads |
|---|---|---|
| screen on | 2 of 2 | ok |
| screen off | 3 of 3 | ok |
| forced light doze | 2 of 2 | ok |
| forced deep doze | 2 of 2 | ok |
| battery saver (location mode 3, foreground only) and doze | 3 of 3 | ok |
| Do Not Disturb (priority) and doze | 2 of 2 | ok |
| after the process was killed, screen off and doze | 4 of 4 | ok |

- Position to start of the sound: 10 to 21 ms. All 21 loads succeeded, each in about half a second from a server on the host.
- The system restarted the service after the kill, and the grid was rebuilt from the stored start.
- No JavaScript thread existed in the process when the alerts came.
- The build asks for no wake lock. Its permissions are those of the manifests of the app and its libraries; the spike adds none. Its provider authorities all carry its own application id.

Run 52765266745 installed the build of this branch over the first one (run 52287542693, commit 1a2997d), after a walk of the first one: its log (14 lines), its recording (100 fixes) and the database rows were unchanged, the version code stayed 1 and the signing certificate is the same. **Start walk** was disabled while a walk ran and left earlier logs as they were. **Copy log** and **Share log** gave the same text, the whole log, for the earlier walk and for one of 231,657 characters. The alerts in every state matched the distance again (18 of 18).

## What an emulator cannot show

It has no satellite receiver, no real suspend of the processor, no speaker that anyone hears, no vendor's battery management and no real movement. A forced doze on it shows how Android's rules treat the service, not how a phone in a pocket behaves.
