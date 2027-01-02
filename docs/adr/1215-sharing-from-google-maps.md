# ADR-1215: A place shared from Google Maps is stored by Kotlin alone, and read when its list is opened

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

Sharing from Google Maps is the main way for new places (ADR-1216, #215). It has to work with the app ended, without a signal and without a request. What Google Maps puts into the shared text is not documented. It is to be seen on a phone (#218); until then the one published example, a name, a phone number and a short link, is the model.

## Decision

**A small activity in Kotlin**, `ShareActivity`, receives `text/plain`. It needs none of the app's JavaScript, which starts too slowly for this. It is transparent but for a panel at the bottom, so that Google Maps stays in view.

**Stored first, then drawn.** The place goes into `places.db` (ADR-1210) on a thread of its own. There is no inbox beside it: one file fewer that can be damaged. Only then the panel says which list it is in, with "Undo", "Other list" and "Close".

**The panel goes away** after 8 seconds without a touch, or the longer time set in Android's accessibility settings. With a screen reader, or while it asks for a list, it stays.

**There is one panel**, which gets every share, also while it is open. Otherwise Android can bring the open one to the front and drop what was shared.

**The whole text is kept.** Kotlin takes only the first link to Google Maps out of it. A text without one is refused and not stored. The subject and title of a share are put before the text if it does not have them.

**The text is read later**, by `readSharedPlace` in `packages/core`, when a list is opened. The name is the one in the link, else the first line with words. Texts that gave no name are read again each time, so a better reader gets them too.

**The position** is stored only if the link itself is that of a position. Otherwise the list says that it is not known yet. The link is not followed (#223).

**The same place** is recognised by its link, for a short link without what follows the "?". The same name is not enough: a chain has many places with one name. An id that another place has already is left out, and joining the two is for #214.

**Which list**

| Shared to | Goes to |
|---|---|
| A list in the share sheet | That list |
| mkfa itself, or a list that is gone | The list used last for sharing; before the first time, the first by name |
| mkfa, when there is no list | A new list, "Want to go" |

**Targets in the share sheet** are shortcuts of the app, one for each list, those used last first. They are published again when lists change, are shared to, or are shown. A switch in "Saved places" takes them out, because the sheet shows the names of the lists.

**What came by sharing stays** when a later export lacks it, and when all lists from exports are deleted. Once an export has the place too, it counts as one of the export.

## Consequences

- mkfa is offered for every shared text.
- If Google Maps makes a new short link each time, the same place shared twice is there twice, until #214 or #209 joins them.
- The menu of the app's icon has the lists too, and opens the app. Android has no way to have them only in the share sheet: a shortcut that is kept out of the launcher is not published.
- Android decides which targets it shows, from Android 10 on. mkfa itself is always among the apps.
- The activity runs in the process of the recorder. Errors in the store are caught and shown in the panel.
- The name of the place is not in the panel, since reading it takes the app's JavaScript.
