# ADR-1083: While recording, the browser follows the parcel around the position, once that is switched on

- **Status:** Accepted; extended to the Android app by ADR-1094
- **Date:** 2026-12-25

## Context

On foot one wants to notice a boundary before crossing it (#83). ADR-1078 draws the parcel for a place that was asked about. A recording has a new position every second, and the page promises that recordings are sent nowhere (ADR-1059).

## Decision

**Off until switched on.** The Record screen has one line for it. Switching it on first says what is sent and to whom, and the choice is kept in the browser's storage. Before that a recording causes no request to a land service; the web test counts them.

**What is sent.** One position, rounded to about a metre as in ADR-1058, to the parcel service that covers it. PAD-US is not asked: it gives no outline.

**When.** The distance and the parcel are worked out on the device from the outlines (`ParcelFollower`). A service is asked only when

- the position is outside the current parcel by more than the accuracy of the fix, and in none of the last 50 parcels visited;
- or, where the service gave no outline, no parcel or no answer, one has moved 50 m;
- and the last request is at least 15 s old, none is under way, and the fix is accurate to 100 m or better.

Somebody who stands still sends nothing after the first request, also after a failure.

**The line** reads "STATE OF WISCONSIN, boundary in 40 m", in the chosen units. The distance is to the nearest boundary, those of holes included, and is rounded down to tens of metres or feet, from 1000 on to tenths of a kilometre or mile. When the boundary is nearer than the fix is accurate, the line says "at or near the boundary" and how well the position is known. Better than 10 m is never claimed, because the parcel map has errors too; neither publisher states how large they are, so 10 m is an assumption.

**Only while recording.** Without a recording the Record screen has no position. The first screen asks for the position once, at a press of "Where am I"; following it there would need a second tracker beside the recorder, so it is left out.

**Browser only**, like the other lookups without the backend (ADR-1058).

## Consequences

- The parcel service can see roughly which parcels somebody walked through, and when, together with the address of the connection. The text before switching on says that the position is sent.
- Up to 15 s, and the time of the request, pass before a new parcel shows after a boundary was crossed.
- A road that is no parcel is asked about every 50 m.
- The next parcel can have the same owner: the line speaks of the parcel, not of the end of the public land.
