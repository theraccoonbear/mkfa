# ADR-1213: What the user says about a saved place is kept apart, and laid over what was found only when it is read

- **Status:** Accepted
- **Date:** 2027-01-02

## Context

No source knows every place, and some matches are wrong (ADR-1209). Places shared from Google Maps have only a name, so most of them end as a suggestion without a kind or a position. What the user says has to go before all of that, and stay (#213).

## Decision

**Three things can be said**, each on its own, in the table `correction` (ADR-1210), as JSON:

| Field | Value | Effect |
|---|---|---|
| `match` | The place of the data, whole, or `null` for "none of these" | Kinds and position of that place, or none from the data |
| `kinds` | A list | Replaces the kinds of every source |
| `position` | Latitude and longitude | Replaces the position of every source |

**Laid over when read.** `applyCorrections` in `packages/core` makes what the list, the filter and the map see. Facts and lookups are stored as before and never changed by a correction. So taking one back brings back what was found, at once and exactly. Imports and lookups do not write to this table.

**A confirmed place is stored whole** and not as a reference into the data: with another version of the data it may have another position, another order, or be gone.

**An exact position that a place came with** stays when a suggestion is confirmed. Only a position set by hand replaces it.

**The kind that the words of a name say** stays when the match is refused, because it is true without it.

**One tap confirms the best suggestion**, at the place itself in the list, in the result of the filter and on the map. If there are others, that is said. "Correct" opens a sheet with all of them, each with its position and a look at it on the map.

**The position is set on the map of the first screen.** While it is looked for, no touch asks about the land, saves a place or opens one. "Where am I" gives the position of the phone as the point, also without asking about the land. Afterwards the app goes back to where it was.

**Several places at once** get a kind from the result of the filter, for example from "Kind not known". Only those in view are changed, all of them or none.

**Undo** is offered after each correction, until something else is done. It brings back what was said before. Later, each correction can be taken back on the sheet.

**A place that leaves an export** is kept when it was corrected (ADR-1210). Without an id and an address it is then found by its title when it comes back. Undoing a share keeps it too.

**When the user deletes a list**, the corrections of places that are in no other go with them, and the question says so.

Rejected:

- Writing corrections into `fact` under a source of their own: a fact adds to others, and a correction replaces them.
- Looking a place up again with the position that was set. It would find more kinds, but what was found would depend on the correction, and taking it back would not bring back the same.

## Consequences

- Nothing about a place leaves the phone. Moving the map to a place loads the tiles of that area, as every move of the map does.
- A place whose position was set still needs its kind set by hand, if it has none.
- Two places of the same name in different towns differ in the sheet only by their position. The data has no names of towns.
- Joining two places (#214) has to decide whose corrections count. They are tied to the id of the place in the store.
- Names, notes and lists are not corrected: they come from Google.
