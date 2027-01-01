# ADR-1207: Lists from Google Takeout are read with a small reader of our own, and a guess is marked as one

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

Google Takeout gives a CSV file for each list of saved places (#206, #207). Google [documents](https://developers.google.com/data-portability/schema-reference/save) the fields and that a description can come first, followed by an empty line, but not the header. By other sources it is `Title,Note,URL,Tags,Comment`, in the language of the account. No real export was at hand for this decision.

The reader has to report the line of a row that it cannot read and go on with the next one: a place that disappears without a word is worse than an error.

Two maintained libraries, both MIT and without dependencies, were tried on 2027-01-01 with a small file:

| | `papaparse` 5.7.2 | `csv-parse` 7.0.3 |
|---|---|---|
| Line breaks within a field | Read | Read |
| Text after a closing quote | All rows from there on become one field, with an error | Stops; with `relax_quotes` the row is kept and the rest is read; with `skip_records_with_error` the rest is lost |
| A quote that is never closed | All rows from there on become one field, with an error | Stops, or the rest is lost, with each option |
| Line of a row | Not given | That on which the row ends |

## Decision

**A reader of our own**, `packages/core/src/saved-places`, without a dependency. The CSV part has about 70 lines and follows [RFC 4180](https://www.rfc-editor.org/rfc/rfc4180). Time grows linearly with the file. Files over 16 million characters or 50,000 rows are refused.

**Columns.** With the names `Title` and `URL`, the names decide, in any order. Otherwise the column of the addresses is found by its content, the others by the order above, and the list is marked `guessed`, so that the preview (#210) can show what was taken for what. There is no table of translated names: none could be checked.

**The description** is taken as it stands, unless it is one quoted field, since a sentence with commas or quotes may not be written as valid CSV. A translated header with an empty line after it is told from a description by the addresses that follow.

**No row disappears.** Each is an entry, or is listed with its line and a reason. Only rows with nothing in them are dropped. A file that cannot be read gives one of three reasons. Nothing throws, and no reason holds text from the file.

**What an address leads to** is read from its text alone. Nothing is asked of Google.

| Address | Result |
|---|---|
| `/maps/place/…`, `?cid=`, `?ftid=` | Place, with name and ids where they are there |
| A position, as of a dropped pin | Place, with that position |
| Another web page, product, image; directions on Google Maps | Other |
| A short link, a search for a text on Google Maps, an unknown form, no address | Cannot be told, and to be shown as such |

Both ids are kept as hexadecimal digits without leading zeros, so that the same id in decimal digits (`cid`) compares equal. The `@` part of an address is where the map was looked at, not where the place is, and is not used.

**The position hint.** The first id is read as that of an [S2 cell](https://s2geometry.io/devguide/s2cell_hierarchy). Google does not document this. The hint has fields of its own, `nearLat` and `nearLon`, so that the type checker refuses it where a position is expected. The 45 lines for the centre of a cell agree with the values published in the tests of the S2 library; a library for the whole of S2 is not needed for that.

## Consequences

- The first real export has to confirm the header and the description. What differs is a change here, and is seen in the preview before anything is stored.
- After a wrong quote in a field of several lines, its other lines are read as rows, and can appear as entries that are no places.
- Files with semicolons or tabs between the fields, as some spreadsheets save them, are refused.
- The reading is not divided into steps (ADR-1003). If a list turns out to hold the app up on a phone, that is to be added.
