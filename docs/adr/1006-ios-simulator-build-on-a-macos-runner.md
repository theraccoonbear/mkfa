# ADR-1006: iOS builds and starts in a simulator, on GitHub's macOS runner

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

There is no Mac to develop on, and Apple's tools run only on macOS, so CI is the only place where an iOS problem can show. GitHub's documentation, read on 2026-12-24:

- [Runner reference](https://docs.github.com/en/actions/reference/runners/github-hosted-runners): "Use of the standard GitHub-hosted runners is free and unlimited on public repositories." Its table for public repositories lists `macos-26`: 3 cores (M1), 7 GB.
- [Billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions): "Larger runners are billed for public repositories."

## Decision

**Runner.** The CI job `ios` runs on `macos-26`. Labels of larger runners are not used. If the repository becomes private, this job costs money.

**No container: an exception to ADR-0004.** macOS runners have no Docker, so the job cannot use `scripts/dev.sh`. `scripts/ios.sh` runs a command with the versions in `tools/ios/versions.env` instead.

| Pinned | How |
|---|---|
| Xcode, simulator system and device | by version; the job fails when the image no longer has them |
| Node | the version in `node.ref`, which `make test` compares; archive checked by SHA-256 |
| CocoaPods | by version, from the image or else from RubyGems |
| Actions | by commit |
| npm packages | by `package-lock.json`; they name the versions of React Native's prebuilt files, the pods and MapLibre Native |

Not pinned: the runner image, which GitHub replaces under the same label, and with it macOS, Ruby and the command-line tools; the libraries CocoaPods itself uses; the contents of pods and prebuilt files, which are fixed by version but not by a checksum in this repository. The job keeps `Podfile.lock` and `Package.resolved` in the `mkfa-ios-logs` artifact.

**Build.** `expo prebuild` generates `apps/mobile/ios`, which is not committed. The build is the release variant for the simulator, with the JavaScript inside and without signing, an Apple account or secrets.

**Retries.** `scripts/ios-retry.sh` repeats only steps that download, and only for network errors. React Native silently builds from source when a prebuilt file seems to be missing; that counts as a failed download. The compiler runs once and may not fetch packages.

**Limit of Expo's scan.** During the build Expo runs a program that looks for module classes, and stops it after 5 s. On a busy Mac it can take longer: a build failed that way (#70), although the same scan had succeeded during `pod install`. [A report to Expo](https://github.com/expo/expo/issues/54576) describes the same and was closed for want of an example to reproduce it; version 58.1.1 has no setting for the limit. `scripts/ios-scan-limit.sh` therefore raises it to 120 s in the installed package, and fails when an update has changed that line. Rejected: declaring the classes, as Expo's message suggests, because the declaration belongs into `expo-modules-core`, and an update that adds a class would then leave it out without an error; and building again, because a compiler error would be repeated too.

**Check.** `scripts/ios-smoke.sh` starts the app in a new simulator. Apple's text recognition must find the distance label in a screenshot within 120 s, and the app's process must still run at the end, at least 30 s after its start. A JavaScript error at start leaves the process running with an empty screen, so the label is needed as well as the process. At the end the label must be read again; the recognition can miss it in a picture that shows it, so it counts as gone after three pictures in a row. The value of the distance is checked by the app's unit tests.

**No tile server.** Tests do not call live map services, so the job makes `tiles.openfreemap.org` point to the runner itself. At first nothing answers there: the check looks for the colour of the route line, for up to 120 s from the start of the app since a slow simulator draws it long after the label (#125), for the notice that the map is missing, and that there is no credit. Then it starts a stand-in, whose certificate the simulator trusts, and the map must appear under the same route (ADR-1032). The real style is not tested on iOS.

**Caches.** The app and its screenshot are reused while nothing they are made from has changed; the simulator does not start then. Xcode's compilation cache is kept for each set of dependencies. Downloads are not cached: they take about 15 s of `pod install`, the rest is unpacking.

**Gate.** The job belongs to `gate`. Four builds of a working app took 12:45 and 13:13 minutes without the compilation cache, 10:16 and 8:01 with it, and all passed the check. Two builds made to fail at start did not pass. The compiler took 258 to 305 s without the cache and 101 to 151 s with it, `pod install` 74 to 127 s, and the check about 3.5 to 4.6 min, mostly starting the simulator. The job waited between 2 s and 10 min for a runner; when it waited long, the Linux jobs did too. The `android` job takes 6 min with its cache and 19 min without, so `gate` waits a few minutes longer when the app changes and hardly at all otherwise. If macOS runners become slow to start or the simulator fails without a fault in the app, take the job out of `gate` rather than repeating it.

## Consequences

- One compilation cache takes 0.45 GB of the repository's 10 GB for caches, beside 0.9 GB for each Gradle cache.
- When GitHub removes the pinned Xcode from the image, the job fails until `versions.env` names another.
- A change of the runner image alone is not tested until an input of the app changes.
- The app needs a Mac with Apple silicon and a simulator. Installing on an iPhone needs signing (M6).
