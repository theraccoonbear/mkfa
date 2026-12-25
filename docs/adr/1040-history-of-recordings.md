# ADR-1040: The list reads stored summaries, TypeScript calculates them, and screens have parents instead of a navigation library

- **Status:** Accepted; the first screen on Android changed by ADR-1094
- **Date:** 2026-12-24

## Context

The app has to list its finished recordings, show one on the map and delete it (#40). With 1,000 recordings of several hours there are millions of fixes, and only `packages/core` can calculate a distance from them. That calculation will change, and recordings from before this change have no numbers at all. A Swift recorder (M6) will implement the same interface.

## Decision

**Where the numbers are.** Migration 2 adds `summary_version`, `distance` and `duration` to `recording`. The list is one query of that table and touches no fix. The columns are written by TypeScript and only stored by the platform, so Kotlin and Swift do not repeat the calculation.

**When they are calculated.** After Stop, for that recording. And while the list is open, for every recording whose summary is missing or has another version, newest first, one page of fixes at a time; an old number stays on the screen until the new one is there. This stops when the list is left, so it does not run while the recorder is on the screen, except for the recording that was just stopped.

**Which version.** The version is what the calculation gives for a small made-up recording with every case it distinguishes: a pause, an interruption, gaps of 15 s and of 16 s, a repeated time, an invalid position, a clock that is set back. When `packages/core` changes, that result changes, and the summaries are replaced. A number to be raised by hand would be forgotten, above all by someone who changes only `packages/core`. It also contains the numbers that the judgement and the smoothing are made with (ADR-1074, ADR-1099). A change that the made-up recording does not show needs the prefix of the version raised; the statistics of #41 have to add theirs to it.

**If the app is killed in between.** A summary is written by one `UPDATE`, version and numbers together. A recording has either the old summary or the new one, or none, and is calculated when the list is opened the next time. There is no record of progress that could be wrong. The migration itself runs in the transaction of `SQLiteOpenHelper`: it happens completely or again.

**Turned phones and large text.** One recording shows its map beside the numbers when the screen is wider than high, since a map between a title and a panel has no height left for the route. The panel scrolls, and the question before deleting takes the place of the numbers there.

**Deleting** is on the screen of the recording, not in the list, and asks on the same screen, because `Alert` does nothing in the browser build. `remove` deletes the row, and the foreign keys take the segments and fixes with it, in one transaction. The store refuses the unfinished recording. The list does not contain it either; it says that there is one and leads to the recorder.

**The recorder comes first.** It is the first screen and stays mounted under the others, hidden from touch and screen readers. Going back to it does not wait for fixes to be read again, and it follows a running recording all the time.

**Navigation without a new dependency.** Every screen has one parent (`navigation.ts`), and "back" leads there: the arrow on the screen, Android's back button through React Native's `BackHandler`, and in the browser its own history, with the screen in the fragment of the address because GitHub Pages serves one page only. React Navigation needs [`react-native-screens`](https://reactnavigation.org/docs/getting-started/) as a further native module and two packages of its own, for what is about 100 lines here. Apps for Android 16 [no longer get `onBackPressed`](https://developer.android.com/about/versions/16/behavior-changes-16#predictive-back) from the system; React Native 0.88 passes the new callback on to `BackHandler`, which the test on the emulator covers.

A new screen is one more case in `Screen`, `parentOf`, `pathOf` and `App`. Screens get functions to call and know nothing of the navigation, so a library can replace it.

**Interface.** `Recordings` (`finished`, `find`, `fixes`, `saveSummary`, `remove`) is the part of `Recorder` that the history needs. Where there is no recorder, `src/history/examples.ts` implements it in memory with made-up recordings, and each screen says that they are examples. That is the browser build, and iOS until M6.

**Privacy.** As in ADR-1005: errors are dropped, not logged, and the screens say only what failed.

## Consequences

- Measured on the emulator (2 cores) with 1,000 recordings of 4 hours, 14.4 million fixes: the migration did not lengthen the start, and the list opened no slower than with 1,000 recordings of a minute (3.4 s against 6.9 s, of which most is the test tool looking for the text). About 125 such recordings a minute were calculated. After an update that changes the calculation, a list like that is up to date after 8 minutes with the list open, the newest first.
- Swiping back from the edge does not work on iOS, and screens change without animation. When iOS gets a recorder (M6), this is the reason to look at React Navigation again.
- When Android ends the app in the background, it opens on the recorder again, not on the screen that was left.
- An app from before this change cannot open the database afterwards: Android refuses to go back to a lower schema version.
