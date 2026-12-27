# ADR-1135: A withheld owner name is a fact of its own, not an unknown one

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

ADR-1008 made Wisconsin's redacted owner names ("NOT AVAILABLE" in the V12 schema) absent, like blank ones, and ADR-0002 reads an absent owner as unknown. Measured on 2026-12-27 (`docs/research/wi-parcel-completeness.md`), Kenosha County withholds 64,144 of its 68,499 parcels and Dane County 25,034 of 218,857 (11.4%); every other county fewer than 300. In Kenosha a parcel almost never has an owner, and the app said only that the parcel data "names no owner". The recording at the Kenosha County Courthouse, a county building, has `OWNERNME1` "NOT AVAILABLE" (`server/test/land/recordings/wi-parcels.json`, recorded 2026-12-27).

Minnesota's regional dataset has no marker for a withheld name (ADR-1019); a name that a county holds back there is expected to be blank, and Carver County, if it is added (#137), publishes none.

Two ways were considered (#135): a list of counties that withhold, kept from the measurement, or a flag from the adapter where the source itself says that a name is held back. A list goes stale when a county changes its policy, and it would also mark parcels whose names are merely blank.

## Decision

**A flag on the party.** `Party.withheld: true` (`packages/core/src/land/source.ts`) is set by an adapter only where the source says that it holds a name back. In Wisconsin that is an owner line that reads "NOT AVAILABLE" in any case. `names` keeps the names that are given; a record whose every name is withheld has `owner: { withheld: true }`. Blank or missing names, and placeholders such as "UNKNOWN OWNER" (ADR-1008), set nothing: absent still means not known, never private and never withheld.

**Never public with a withheld name.** A name that is held back can be anyone's, so a record with `withheld` is not called public, whatever the other names are.

**Minnesota sets no flag.** Its data has no marker, so a blank owner there stays unknown.

**What the app says.** Where the owner would be shown, a neutral line says that the county does not publish the name:

- the headline, when no parcel names an owner and one withholds it: "The county does not publish the name of the owner of this parcel.";
- the parcel's row: "Owner: not published by the county", or the given names followed by "another name not published by the county";
- the line while recording: "Owner name not published by the county".

A given name always comes first: the headline names the owners that are known.

## Consequences

- No list to keep: when a county starts or stops withholding, the next load of the statewide layer shows it, within the hour of the cache (ADR-1008).
- The flag passes through the backend, the browser build and the Android app unchanged, since all of them use the adapters in `packages/core/src/land`.
- It is reversible: dropping the flag in the adapter brings back ADR-1008's behaviour, and the app falls back to "names no owner".
- A source that withholds names without saying so (Minnesota, Carver) still shows them as unknown. Telling those apart would need a per-county statement from the publisher, which is not in the data.
