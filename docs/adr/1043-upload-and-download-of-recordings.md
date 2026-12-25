# ADR-1043: Recordings are uploaded in numbered pieces and downloaded by a cursor per account

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

The phone is the source of a recording and can be offline for days (ADR-1005). Its recordings are to reach the backend, and from there the other devices of the account, over connections that lose answers (#43). 12 hours at one fix a second are 43,200 fixes, 5 to 6 MB of JSON. The app half is #44.

## Decision

**Ids.** The app gives each recording a random UUID, version 4; other versions are refused, because they can tell a time or a device. The key in the database is account and id together. So nobody can take an id from somebody else, and every query names the account: an id of another account is answered like one that does not exist, for uploads too.

**Upload**, of finished recordings only:

1. `PUT /recordings/ID`: start, end, and the segments with cause, start, end or null, and number of fixes. Answers `missing`, the numbers of the pieces to send.
2. `PUT /recordings/ID/pieces/N`: the fixes from N × 1000 on, one list per field, null where the receiver gave nothing. Answers `complete`.

What a piece holds follows from its number, so both requests can be repeated and pieces can come in any order. The same content again changes nothing; other content is a conflict (409). After any failure the app starts again with step 1. The transaction that stores the last missing piece completes the recording.

**What is complete does not change.** There is no request for it. A device can therefore keep what it has downloaded, and the numbers of the pieces stay valid while it does.

**Download.** `GET /recordings?after=CURSOR` lists ids that were completed or deleted since, 500 at a time, with the next cursor. `GET /recordings/ID` and `GET /recordings/ID/pieces/N` answer in the form of the upload. Incomplete recordings are in none of these.

**Deletion** removes the content and keeps the id, so that every device hears of it whatever its cursor, and an upload that arrives later is refused (410).

**Why the cursor misses nothing.** Every write first locks the row of the account and holds the lock until its commit. A change gets its number, `accounts.last_change` plus one, under that lock. So the change with number N + 1 gets it only after number N is committed, and a query that sees one change sees all before it. A sequence or a time stamp would not do: they are given out before the commit, and a device could read number 8 and move on while 7 is still being written. A recording has only its latest number, so a deletion replaces the completion and moves behind every cursor. The lock is also taken before any other, which rules out deadlocks, and it makes a deletion of the account come before or after each write.

A cursor beyond the last change, as after restoring an old backup, is refused, and the device begins without one.

**Validation** is in `packages/core`, for both sides: exact fields, whole milliseconds from 1970 to 9999, finite numbers, positions on the globe, no negative accuracy or speed, START as the first cause and nowhere else, or IMPORT for all segments (ADR-1042), counts that add up. An unknown field is refused, because dropping it would lose it silently.

**The order of times is not checked.** Starts and ends come from the phone's clock, fixes from the satellites'. With a phone that is ahead, a recording that was cut off ends before it starts. ADR-1005 stores what the receiver gave, and a refusal would keep such a recording off the backend for good. The order that counts is that of the lists.

**Limits**

| | Limit | Why nobody honest reaches it |
|---|---|---|
| Fixes of a recording | 1,000,000 | 11 days without a pause |
| Segments of a recording | 5,000 | One every 9 seconds for 12 hours |
| Body | 512 KB, a piece 256 KB | The longest possible JSON of 5,000 segments and of 1,000 fixes fits |
| Fixes and segments of an account | 50,000,000 | 3.8 hours a day for ten years; about 3 GB |
| Recordings of an account, deleted ones included | 50,000 | 13 a day for ten years |
| Requests of an address | 600 a minute | 12 hours take 45, so a minute moves 160 hours of recording |

Uploads that are not complete after 30 days are removed when somebody begins another; the app can start them again. Nobody could see or delete them otherwise.

**Storage.** One row per piece with one array per field. Measured with PostgreSQL 18 of the compose stack on a 4-core host: 8 synthetic walks of 12 hours, one piece per statement and transaction, sizes with indexes, times as medians for 12 hours. The two sizes are for positions with all digits of a double and for positions rounded to 1e-7 degrees.

| | Bytes per fix | Write | Read |
|---|---|---|---|
| Row per fix | 124 / 124 | 484 ms | 143 ms |
| **Arrays per piece** | 58 / 45 | 467 ms | 141 ms |
| Arrays, LZ4 | 56 / 50 | 359 ms | 131 ms |
| `json` | 90 / 67 | 456 ms | 58 ms |
| `jsonb` | 79 / 62 | 372 ms | 78 ms |
| Packed doubles in `bytea` | 47 / 39 | 228 ms | 35 ms |
| The same, bytes regrouped and deflated | 32 / 28 | 132 ms | 43 ms |

Every form gave back the same values. Arrays take half the space of rows and stay readable in SQL. Packed bytes would save up to another half, but in a format of our own that nothing else can read; 10 ms per piece are not worth that. PostGIS is not used: nothing asks where a recording is, and a geometry has no place for null or for eight fields. The segments are one `jsonb` value.

Through the API, one request after the other on the same host, 12 hours upload in 0.8 to 1.2 s and download in 0.3 s.

**Deleting an account** goes by the foreign keys (ADR-1014), but in steps of a million fixes within one transaction: a full account takes 8 s, and a statement may take 2 s (`server/src/main.ts`).

**Privacy.** Routes are logged as patterns (ADR-1007), so neither ids nor positions reach the log, and no URL has a position. `make stack-test` searches the logs of server and database.

## Consequences

- Each account writes one piece at a time. More at once only wait for each other, so the app should send them in turn.
- A new cause or field has to be known to the server before an app sends it.
- Changing a recording later, such as a title or a cut, needs data of its own beside it.
- Other devices see a recording only after it has been finished and uploaded whole.
- The ids of deleted recordings are kept until the account is deleted.
- After restoring a backup of the database, a device whose cursor is not beyond the last change misses what gets the numbers it has already seen. The app would have to start without a cursor.
- Zero loses its sign, as JSON written by JavaScript has none.
