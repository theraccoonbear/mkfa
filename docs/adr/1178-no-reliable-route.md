# ADR-1178: Without a reliable route a recording is shown as received, and says why

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

A walk whose positions slide away and back from its start on could not be opened (#178): the judgement (ADR-1074) returned fewer judgements than there were fixes, and the app said that the recording cannot be read. The list never got its numbers.

**The cause.** While no fix is final yet, the chain gives up its older half when it is undecided for more than 160 fixes. Explanations that begin with one of those stayed. When all that were left began with the same one, the chain looked for it among what it still had, did not find it, and dropped all open decisions.

**When a real recording meets it.** Only at the beginning of a segment, so after Start, Resume or an interruption, and only when more than 160 fixes, about 3 minutes, allow no decision: the positions move faster than anybody on foot nearly all the time, yet come back again and again to where a walk could have been. That fits a receiver without a clear view of the sky from the start; no real recording of it was looked at. Synthetic walks with slides from the start failed at 12 and 25 m/s in all of 80 runs, at 8 m/s in 9 of 40 and at 6 m/s in none, and from a length of 350 s on. The same slides after 5 good minutes did not fail. Neither did a walk without the ordinary error of a receiver.

Where it did not fail, such a walk was no better off. In the walk without that error, twelve single fixes, minutes apart, were kept and joined by straight lines, and shown as the route.

## Decision

**Every fix has a judgement.** What was given up cannot become final a second time (`chain.ts`). The chain then decides from what it still has. A recording that had all its judgements before has exactly the same ones now, since only the case that failed takes another way.

**A route is not reliable** when both are true (`JudgedRoute`):

- more than half of the valid fixes are left out, and
- nowhere are fixes in use for 5 minutes without a gap of more than 15 s or a jump.

The second keeps the hike of somebody who then drove home, and a good walk after a bad start.

**The app then shows** the points as received with their distance and the duration. A notice says that no reliable route could be worked out, and why. There are no statistics, no switch for the received points and no "Follow this route". The list has the same distance. The version of the summaries is raised, so they are calculated again once.

## Consequences

- The stored fixes, the files and the judgements do not change. The presentation changes for recordings that opened before with a route made of leftovers.
- A ride is such a recording too, so the notice names a vehicle as a reason. A recording that was not made on foot (ADR-1168) gets the card of that decision instead of this notice, never both. "Follow this route" stays hidden whenever there is no reliable route.
- Positions scattered at random around the truth are not recognised: the judgement puts most of them between a few that happen to fit, so they count as in use.
- The preview of a GPX file and the record screen just after Stop show the points as received with the same notice, and a route chosen for following before is not followed any more (ADR-1168, step 3). While recording nothing is said.
