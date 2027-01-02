# ADR-1216: New saved places come in at once by sharing or saving in mkfa, and Google's scheduled export is the safety net

- **Status:** Proposed; points 1 (#215) and 7 (#210) are built, and point 2 for the map (#219)
- **Date:** 2027-01-01

## Context

Saved places (#206) have to keep up to date without regular work, first of all on Android. Google gives accounts in the United States no direct access to the lists. What comes by itself is an export every two months, for a year, into Google Drive. That is too old to be the main way. The findings, with their sources and what is not known, are in [docs/research/saved-places-updates.md](../research/saved-places-updates.md).

## Decision

**1. Sharing from Google Maps is the main way for places found there** (#215). Each list is a target of its own in Android's share sheet. The place is stored before anything is drawn, without a request and without a signal. A small panel says where it went, with "Undo" and "Other list". mkfa's plain entry does the same with the list used last, since Android decides which targets are shown. The shared text is kept whole, because its form is not documented.

**2. mkfa's own lists are complete in themselves** (#219, #220). A place is saved from the map, with the name, kind and position that the tiles have, or by its name. Google's lists are the start and a source, not the only place where things are kept.

**3. The scheduled export is the safety net** (#216, #221). It brings what was saved only at Google, and changes and removals there. It is fetched once a day at most and taken over without a question. What looks wrong is held back: a missing list, an unreadable file, many removals at once.

**4. An export removes only what Google has known** (#214). Each membership of a list notes where it came from. A shared place, or one saved in mkfa, stays when an export lacks it. What was taken out in mkfa stays out.

**5. The way out of Google Drive**, the first that works:

| | Way | Why in this place |
|---|---|---|
| a | Android's folder picker with lasting permission | Nothing to register, only one folder. Probably not offered by Drive |
| b | `drive.file` with the folder picked once | Narrow. Probably does not cover later files |
| c | `drive.readonly` in a Cloud project in Personal mode | Works by the documentation, for the project's owner only |

The app gets its token on the phone, from Google Play services. No backend, no secret and no token of ours is involved, and signing in to mkfa (ADR-1014) stays separate: that asks for no data.

**6. The renewal** (#222) cannot be avoided. mkfa reminds when the newest export is older than 75 days, or 11 months after the first, and opens Takeout with everything chosen. The same link gives a fresh export at any time.

**7. Opening a file by hand** (#210) is the first load, and remains for everybody without Google Drive.

**Left out:** reading pages of Google Maps or the link of a list, and driving Takeout by a program, because of Google's terms. Following the short link of one shared place is a request to Google and waits for the owner's decision (#223).

Rejected:

- **The export as the main way:** two months old.
- **A project in Testing:** the consent ends every seven days.
- **Fetching through the backend:** the lists would pass through a server, and a restricted scope then needs a yearly security assessment.
- **A script in the user's account as the first choice:** narrower than c, since it hands out only the lists, and open to anybody, but it is code to paste, with a warning to click away and a secret address. It is the way to look at first if others are to use this.
- **Another company's sync app, or Dropbox:** one more party that can read the files.

## Consequences

- A place shared to mkfa is not saved at Google by that, and one saved only in Google Maps is not in mkfa before the next export.
- Removing a place in Google Maps is seen after up to two months. Removing it in mkfa counts at once there.
- A shared place has no position until its name is matched, an export brings its address, or the user sets it.
- With c, the token could read all of Google Drive. The app asks only for exports of Takeout, and the consent can be withdrawn in mkfa.
- c serves one person. For the public, a and b would do if they work; otherwise it is the script, or a yearly review by Google that mkfa may not qualify for.
- c is tied to the signing key. A key of our own (ADR-1106) needs a new client.
- b and c add Google Play services to the app.
- Three checks on a phone (#218) can change points 1, 5 and 6. Nothing was tried with a real account.
