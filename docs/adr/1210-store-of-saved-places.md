# ADR-1210: Saved places are in a database file of their own, and an export is shown before it is stored

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

Lists from a Google Takeout export are to be kept on the phone (#210). Later, places come in by sharing from Google Maps (#215), a new export updates the lists (#214), data on places give kind and position (#209), and the user corrects both (#213). The recordings must not be at risk from any of this.

## Decision

**`places.db`**, beside `recordings.db` in the directory that Android never backs up. `recordings.db` keeps its schema and version, as it did for the events (ADR-1159). The class is in the recorder's Kotlin module, because it shares the code for damaged files and the instrumented tests with it. Nothing in the recorder calls it.

**Tables**

| Table | Holds |
|---|---|
| `list` | Name, description, where it came from, when the export was made and when the list was last used |
| `place` | Both ids of Google, the link and the name in it. One row, however many lists the place is in |
| `membership` | A place in a list: where it came from, title, note, tags and comment as the source has them, the shared text, and when the user took it out |
| `fact` | What one source knows: exact position, address, kinds. A row for each source |
| `lookup` | Whether a match was found, none, several, or the place is outside the covered area. No row means not tried |
| `correction` | What the user says |

`lookup` is written since ADR-1211, `correction` since ADR-1213. Everything is there from the start, so that #209, #213, #214 and #215 need no migration: an older build refuses a newer version of the file. Where a value has many possible forms, it is text in JSON.

**Who may remove what.** A membership notes its origin. Replacing a list by a newer export removes only those with the origin `export`; what was shared, or taken out by the user, stays as it is. A place without any list goes, unless it has a correction. When the user deletes a list, the places that are in no other list go with everything about them.

**The same place** is recognised by Google's second id, without one by its address, and then by its title within the list.

**The position hint is not stored** as a position. It follows from the first id, which is.

**A damaged file** is put aside as `places-damaged-N.db` and never deleted, with the rules of ADR-1173: a second try, then a new file, and no second one within a minute. The lists can be had again from an export, but corrections cannot.

**Migrations** are appended to `PLACE_MIGRATIONS` and never changed.

**The way in.** An export comes through the file picker, "Share" or "Open with". Android now offers the app for `application/zip` and CSV too. The first bytes, the name and the type decide whether a file goes to this import or to that of GPX files (ADR-1042); what cannot be told is refused there.

**Archives are read from start to end** and never written to the device. Only files ending in `.csv` are kept, in memory.

| Limit | Value |
|---|---|
| Files in the archive | 20,000 |
| Unpacked size of all of them | 1 GiB |
| CSV files together | 32 MiB |

An export of everything in an account is over this, and the refusal says to choose only "Saved". An archive without its end record is damaged: otherwise one that was cut off between two files would look like a whole one, with lists missing.

**Which CSV files are lists** is told by what is in them, because the names of folders are in the language of the account: known column names, or at least one place. Others are counted.

**Before storing** a screen shows each list with the number of places, what is left out, and each row that cannot be read with its line and reason. Entries that are web pages, products or images are left out and counted. Those that cannot be told are stored and marked. A list with the name of a stored one is replaced only when that is chosen.

**When the export was made** is the time of the file in the archive, which archives keep without a time zone. For a CSV file on its own it is not known.

**A second kind of file,** such as the JSON files of other products that hold exact positions, would be one more ending in `ExportReader`, one more reader in `packages/core`, and one more source in `fact`.

**Other threads.** Reading and storing do not run on the thread that the app's native modules share, so the recorder goes on answering.

**The way to the lists** is one link on the map, beside the one to the offline maps. Opening a place in Google Maps is the only thing that leaves the app, and only on a tap.

## Consequences

- The name of a list is the name of its file. Whether Google changes a name for that is not known.
- Android offers the app for every zip file, and mkfa refuses most of them.
- Two places can turn out to be the same, such as one that was shared without an id. Joining them is for #214.
- The ids of Google in two lists lead to one place, so a correction counts in both.
- Android's "keep app data" when uninstalling covers this file too.
