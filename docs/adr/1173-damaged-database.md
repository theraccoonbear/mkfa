# ADR-1173: A damaged database is put aside, never deleted

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

All recordings of a phone are in one SQLite file, `recordings.db` (ADR-1005), and there is no other copy until sync. `SQLiteOpenHelper` uses Android's [`DefaultDatabaseErrorHandler`](https://developer.android.com/reference/android/database/DefaultDatabaseErrorHandler) unless it gets another. Read in the [source of Android 16](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/android16-release/core/java/android/database/DefaultDatabaseErrorHandler.java) and shown by `DamageTest` on the emulator:

- **It deletes the file**, with its log. When the damage shows on opening, an empty database takes its place without an error, and the app would say that there are no recordings. When it shows later, a single damaged page that is read is enough to lose everything.
- **It runs** when SQLite answers [`SQLITE_CORRUPT` or `SQLITE_NOTADB`](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/android16-release/core/jni/android_database_SQLiteCommon.cpp) while the file is opened or a statement runs. A full disk and errors in reading or writing are other exceptions and delete nothing.

**How likely is damage?** Rare, but no number is known, and none was measured. SQLite's own [list of causes](https://www.sqlite.org/howtocorrupt.html) names storage that claims to have written what it has not, failing flash memory, files that are changed or renamed while in use, and bugs. A killed process or an empty battery alone does not damage a file, as long as the storage keeps the order of writes. The recorder commits once a second for hours, on phones that run empty outdoors.

## Decision

**The store never deletes the file.** It gives SQLite a handler that does nothing, and deals with the damage itself:

1. The access is tried again with a new connection, in case the file was only read wrongly.
2. If it is damaged still, all connections are closed. No other thread can use the database meanwhile, since SQLite [does not notice](https://www.sqlite.org/howtocorrupt.html) that an open file gets another name.
3. The file and what is beside it (`-wal`, `-shm`, `-journal`) are renamed to `recordings-damaged-N.db` and so on, in the same directory, with a number that is free. Renaming needs no room for a copy.
4. Only then a new `recordings.db` begins, and the access is made to it.

**A recording that runs goes on** in the new file as a new recording, also when the damage shows after the process was killed.

**When something fails**

| | |
|---|---|
| The file cannot be renamed | It stays as it is, no new one begins, and each access tries again |
| The process ends, or a rename fails, after the first of several files | Before anything is opened, the rest is moved to the same number. SQLite would delete a log without its database |
| Damage again | The next number. Within a minute of the last time the file stays in use and accesses fail, or broken storage would fill up with files |
| The disk is full | No damage. Nothing is moved |
| Fixes cannot be stored, for any of these reasons | They wait in memory, up to 20,000, and are stored in their order before the next one, a pause or the end. Beyond that the oldest are given up, and the event `storageWorks` counts both. Those that wait are lost if the process ends before |

**Ids go on.** The ids of the new file begin at the time in milliseconds. The app remembers recordings by their id, such as the one that is followed, and must not find another one under it.

**What the user sees.** The screen for recording says that earlier recordings could not be opened, that the file was kept and that a running recording goes on as a new one, until the notice is hidden. The list of recordings always says so while there is such a file.

**Schema and version stay** (2), and there is no migration. An older build opens the new file. It does not know the kept ones and leaves them alone, but it deletes a damaged file as before.

**`events.db`** (ADR-1159) keeps Android's own handler: a damaged file is deleted and a new one begins. It holds only what explains gaps, no recording depends on it, and keeping it would need the same care for little use. Neither file depends on the other: damage to one changes nothing in the other.

**Events after damage to the recordings**

- The events of a running recording go on under the ids of the new one, from the moment it begins. Those before keep the ids of the recording in the kept file.
- The app removes events whose recording does not exist. While a damaged file is kept it does not do so, since nobody can tell which recordings that file has. The events of a recording that the user deletes, or that has no fix, are still removed by its id.
- There is no event about the damage itself: the notice and the kept file tell of it.

## Consequences

- One damaged page puts all recordings out of reach, though most could be read. Getting them back is #176. Until then the kept file is only reachable with the app's own access to its directory.
- Kept files take room until then. Nothing removes them but uninstalling the app without keeping its data.
- A log that is damaged itself is not detected: SQLite ignores what comes after the first bad frame. When the last connection closes, SQLite writes the good part into the database and removes the log.
- Damage that SQLite does not notice, such as a changed digit in a position, stays unnoticed. Nothing checks the whole file at each start, which would read all of it.
- A summary or a list that hits the damage while a recording runs splits that recording.
