# ADR-1219: A place is saved from the map that is drawn, and a tap on its name does not ask about the land

- **Status:** Accepted
- **Date:** 2027-01-02

## Context

Places are to be kept in mkfa itself, without Google (ADR-1216, #219). The tiles of the map have named places with a kind and a position, in the layer [`poi`](https://openmaptiles.org/schema/#poi). A tap on the map already asks who owns the land there (ADR-1094).

## Decision

**What a touch does**

| Touch | Leads to |
|---|---|
| Tap on a named place, or up to 16 points beside it | Saving that place. The land services are not asked |
| Tap anywhere else | The land, as before, and a button to save that point |
| Holding any point | Saving that point |

"Whose land is this?" leads from saving back to the land. All of this is on Android only; elsewhere every tap asks about the land.

**Two taps save a place**: its name on the map, and a list. Another list is one more tap, and a tap on a list that has the place takes it out.

**Nothing is asked of anybody.** MapLibre says what is drawn around the finger, also on a kept map (ADR-1114). Named places are told from roads and towns by `subclass`, which only that layer has, so the names of the layers in the style do not matter.

**What is stored** (ADR-1210)

| | Named place | Held point |
|---|---|---|
| Source of the fact | `map` | `user` |
| Position | That of the tile | That of the finger |
| Kind | From `subclass`, else from `class` | Chosen, or none |
| Name | That of the map | Typed, or none |

The membership has the origin `mkfa`. The kinds are those of ADR-1208. What fits none of them has no kind.

**It is looked up like every other saved place** (ADR-1211), on the phone, by its name and its exact position, the next time "Saved places" is opened. The result is added: it never changes the kind or the position that the map or the user gave. The list says that a kind is from the map, or was chosen.

**The same place** is one with the same name from the map within 30 m, because the tiles of another zoom have it a little elsewhere. Joining it with the same place from an export or a share is for #214.

**Google Maps is opened at the position**, by a Maps URL. The tiles do not say the town, and by the name alone another place of that name could open.

**Lists of mkfa's own** can be made, renamed and deleted. A list of an export cannot be renamed, because the next export finds it by its name. Two lists cannot have the same name, for the same reason.

**Taking out** of a list keeps the row with the time, so that an export does not bring the place back. "Undo" takes that time away again.

## Consequences

- Where names stand close together, a tap meets one easily. The land is then one tap further.
- The tiles lack small places, and names show only when zoomed in. Holding a point is the way for those.
- A name that is wrong in OpenStreetMap is saved like that until it can be corrected (#213).
- The position in the tiles of a low zoom can be some metres off.
- Places that were taken out stay in the file until their list is deleted.
