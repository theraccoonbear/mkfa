# ADR-1211: Saved places are looked up on the phone in short steps, and the filter by kind counts what it does not know

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

Crossing lists with kinds (#211) needs the kind of each saved place. ADR-1208 has the data, ADR-1209 the matching, ADR-1210 the store. This is how the app brings them together.

The matching is TypeScript, which runs on one thread together with everything that answers a tap. Measured with Hermes 0.13 on a PC and the files of the app; a phone is slower:

| | In one piece | In steps |
|---|---|---|
| Opening both files | 0.5 s | longest step 18 ms |
| A place with a hint, in a city whose data is not unpacked yet | 0.7 s | longest step 21 ms, then 28 ms at most for the comparison |
| A place by its name alone | 0.9 s on average, 2.4 s at most | longest step 29 ms |

## Decision

**In steps, on the same thread.** Unpacking, splitting into words and searching are generators that stop after some kilobytes or a hundred names. The app runs them for 16 ms at a time and then lets everything else have its turn. Scrolling does not depend on that thread, and neither does the recorder (ADR-1005).

Rejected: the matching again in Kotlin (two versions that have to give the same result, and a third for iOS); a second JavaScript engine on a thread of its own (a large dependency for work that is done once).

**When.** When "Saved places" is opened, and after an import. It goes on while other screens are used, stops with the app, and goes on from there the next time. Results are stored every two seconds.

**Only what is new.** The version in `lookup` names the matching, the data, and the name, position and hint that the result was made with. A place is looked up again when one of them differs. To know that, only the head of the files is read.

**What is stored**

| | Where |
|---|---|
| Result, confidence, up to five candidates with the source of each | `lookup` |
| Kinds and position of a match that is sure | `fact`, source `data` |
| Kinds from the words of the name | `fact`, source `name` |

A suggestion gives no fact. The lookup writes only these two sources and the store refuses others, so what an export, sharing, the map or the user says is never changed. It does not touch `correction`.

**An exact position** of a place is used for the lookup, that of the user before others, and is not replaced by that of the data.

**The list says for each place** its kinds and where they are from, or why there are none: only a suggestion, not found, outside the area, position not known, or not looked up yet.

**The files** are assets of the recorder's Kotlin module, so only the Android app has them; the browser build and iOS do not grow. The licence texts lie beside them, now with those of the ODbL and CC0, and the About screen shows them without a connection.

**The screen that crosses lists with kinds** has one page for the choice and the result. The logic is `crossPlaces` in `packages/core`.

- Nothing chosen is no condition. Whether any or all of the chosen have to fit is asked only once two are chosen.
- With a kind chosen, the chosen lists fall into five groups: the kind fits, only a suggestion fits, the kind is not known, the place is outside the area, or the kind is known to be another one. The first is the result. The numbers of the next three stay above the list, also when they are 0, and each group can be shown below the result. Only the last is left out without a number, since nothing about it is uncertain.
- A suggestion of another kind counts as "not known": it could be wrong.
- A kind that is only from the name counts as known, but does not hide a suggestion, because a name does not say everything.
- What the user says about the kind replaces what was found. What the map says, where a place was saved from, is added to it.
- The order is by name, or the nearest first. The phone is asked for the position only for that. A place has a distance only from an exact position; the hint is not used, not even as an approximate one, because it can be 11 km off. Those without are counted and come last.
- The choice is kept until the app ends, in memory only.

## Consequences

- Nothing about a place leaves the phone.
- Places without any position, such as those shared by a short link, take longest and come last.
- With a new version of the data, all places are looked up again.
- How long it takes on a phone is not measured yet. The emulator test prints the time for 62 places.
- A suggestion is confirmed by hand (ADR-1213).
