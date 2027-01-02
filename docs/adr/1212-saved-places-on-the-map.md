# ADR-1212: The saved places on the map are those of the list, and only exact positions are drawn

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

Lists of saved places can be crossed with kinds (ADR-1211). The result is to be seen on the map of the first screen, and limited to the area shown there (#212). That map already has the parcels, the position and the place that was asked about, and a tap on it asks about the land (ADR-1094, ADR-1219).

## Decision

**One choice for both.** The lists, the kinds, the groups that are shown too, the area and whether the places are on the map are kept in one place in memory until the app ends. The list and the map work out their result from it with the same code. Nothing is stored.

**They are on the map only when asked for**, with "Show on the map" above the list. While they are, a bar on the map says how many are in view and how many are not shown because their position is not known, and has "Hide". Hidden is how the map begins.

**Only an exact position is drawn.** The position hint (ADR-1207) is not used, not even with a mark of its own: it can be kilometres off. Places without an exact position are counted, on the map and in the list.

**The area is the one that the map shows now**, or showed last when the list is open. It follows the map and is not a box that was drawn once. So the map itself does not need the condition: what it leaves out is outside the picture. In the list, places without an exact position are left out by it, with their number.

**A touch**

| Touch | Leads to |
|---|---|
| Tap on a symbol, or up to 12 points beside it | The place: kinds, lists, notes and link |
| Tap on a group | The map moves closer, until the group falls apart |
| Anything else | As in ADR-1219 |

MapLibre React Native passes a tap on a source on to the map. That is stopped there, so that the land is not asked about and nothing is saved by the same tap. Places that lie under one finger open together, the nearest first. "Whose land is this?" asks about the position of that place, and only then does it leave the phone.

**Grouping is MapLibre's own** (`cluster`), from 36 points apart and up to zoom 16. It works outside JavaScript, and the places are handed over once, not on each move.

**Symbols are circles**, in two sizes of meaning: a disc with a white middle for a place, and a larger one with a dot in the middle for a group, in three sizes from 2, 10 and 50 places. The position has a white edge around a dark middle, so the two differ without colour. The kit has no symbol for a saved place. ADR-1139 rejects circles that differ in colour only, and these do not.

**A group has no number.** Letters need the glyphs of the map style. Without a connection they can be missing, and MapLibre draws nothing of a source until they are there.

**Order:** above the parcels, below the circle of accuracy, the place asked about and the position. Each layer names the one above it, and the last names the circle of accuracy (ADR-1139).

Rejected: marking approximate positions, which needs a second symbol that has to be explained, for places that can be kilometres away; an area that stays as it was when it was chosen, because the map and the list would differ after the first move.

## Consequences

- No position of a place is in a request before somebody asks about its land. Moving the map to the places loads tiles of that area, as every move of the map does.
- They also show on a kept map and when no map is there at all.
- After a start of the app they have to be put on the map again.
- A place whose position is wrong is drawn there until it can be corrected (#213).
- The browser build and iOS do not have this.
