# ADR-1210: Saved places are in a database file of their own, with room for what comes next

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

`lookup`, `correction` and some columns are not written yet. They are there from the start, so that #209, #213, #214 and #215 need no migration: an older build refuses a newer version of the file. Where a value has many possible forms, it is text in JSON.

**Who may remove what.** A membership notes its origin. Replacing a list by a newer export removes only those with the origin `export`; what was shared, or taken out by the user, stays as it is. A place without any list goes, unless it has a correction. When the user deletes a list, the places that are in no other list go with everything about them.

**The same place** is recognised by Google's second id, without one by its address, and then by its title within the list.

**The position hint is not stored** as a position. It follows from the first id, which is.

**A damaged file** is put aside as `places-damaged-N.db` and never deleted, with the rules of ADR-1173: a second try, then a new file, and no second one within a minute. The lists can be had again from an export, but corrections cannot.

**Migrations** are appended to `PLACE_MIGRATIONS` and never changed.

## Consequences

- Two places can turn out to be the same, such as one that was shared without an id. Joining them is for #214.
- The ids of Google in two lists lead to one place, so a correction counts in both.
- Android's "keep app data" when uninstalling covers this file too.
