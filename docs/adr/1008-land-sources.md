# ADR-1008: PAD-US is on by default, Wisconsin parcels are built but off

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

ADR-0002 requires each source's terms to be checked before it ships. The use to be allowed is a public app that shows the answers, owner names included, through our own server with a cache. Everything below was read on 2026-12-24.

### PAD-US (USGS): allowed

- The [PAD-US 4.1 release](https://www.sciencebase.gov/catalog/item/652d4fc5d34e44db0e2ee45e) says "Public Domain", and its FGDC metadata, attached there, says "These data are in the public domain". It gives the citation used as attribution, and no warranty.
- The [PAD-US Data Overview](https://web.archive.org/web/20261222015138/https://www.usgs.gov/programs/gap-analysis-project/science/pad-us-data-overview) says the data can be "incorporated into web or mobile based recreation apps". usgs.gov refused our requests, so this is the Internet Archive's copy of 2026-12-22.
- The [service's page](https://www.arcgis.com/home/item.html?id=d1c464bac63d44bc88a4a059dc69d259) repeats "public domain", but adds that users must follow the terms of the PAD-US Data Explorer. No such terms were found; the page it links for them is the overview above.
- The metadata lists unsuitable uses: legal boundaries, proof that something is or is not at an exact place, and areas finer than 1:24,000. It recommends the manager over the owner for federal land.

The service first tried, `Manager_Name`, holds version 3.0. `Manager_Name_PADUS` holds 4.1 and is described as the current data. It combines fee land, easements, designations and proclamation boundaries.

### Wisconsin statewide parcels: not clearly allowed

- The [service's page](https://www.arcgis.com/home/item.html?id=2386813b23ea4e51a009f7d1d6b76e02) says "This data free for public consumption as of: 06/30/2026".
- The [data page](https://www.sco.wisc.edu/parcels/data/) links the service, provides the data "free of charge", asks users to fill in a feedback form, and gives no warranty.
- No license was found, and nothing on republishing, caching or showing owner names in another public app.
- [Wis. Stat. 757.07(4m)](https://docs.legis.wisconsin.gov/document/statutes/757.07) requires "any provider of a public-facing land records website" to let judicial officers opt out of the display of their names. The definition, a public website to "search and retrieve a real estate property database or geographic records", may include this app. The state's own [shield requests](https://www.sco.wisc.edu/parcels/shielding/) apply only to the state's map.

## Decision

**Sources.** `LAND_SOURCES` lists the sources to ask; the default is `pad-us`. Turning on `wi-parcels` on a public server needs, first, a confirmation from the State Cartographer's Office that this use is allowed, and a decision on the opt-out process.

**Interface.** An adapter says where it can have data and answers a point with the source's date, its attribution and all records there (`packages/core/src/land/source.ts`). It may ask several layers. Date and attribution come from the service itself, so they follow a new release.

**Endpoint.** `POST /land/lookup` with `{"lat", "lon"}`, because proxies log URLs. The sources are asked by POST as well. Per covering source the answer is `match` with every overlapping record, `unknown`, or `failed`. No covering source gives an empty list, which also means unknown.

**Records.** Names stay as the source spells them. Empty, padded and redacted values ("NOT AVAILABLE" in Wisconsin) are absent; so are PAD-US's "Unknown", and "Designation" in place of an owner. PAD-US's free-text local names and Wisconsin's mailing addresses are not used. `category` must be shown: an easement or a proclamation boundary can cover private land.

**Failures.** 6 s per source, 512 kB per response, no redirects. An answer that is malformed, incomplete or an error is a failure, never "unknown": the Wisconsin service sends errors with HTTP 200 and an empty message.

**Cache.** In memory, 1000 answers per source, at positions rounded to about a metre. Neither publisher sets a limit. PAD-US is kept for a day, since it changes about yearly; Wisconsin for an hour, so that a name the state removes is soon gone here too. Failures are not kept.

**Rate limit.** 30 lookups a minute and 500 a day per client address, or per /64 for IPv6, counted in memory. Behind a proxy every client has the proxy's address and shares one limit, unless `TRUSTED_PROXIES` names the proxy; only then is `X-Forwarded-For` read. The proxy must append the address it sees, or clients can invent theirs.

## Consequences

- By default only PAD-US answers, so "who owns this?" is mostly unanswered until the Wisconsin question is settled.
- Counts and cache belong to one process: a restart clears them and each further instance adds its own.
- The limit does not stop someone with many addresses, and people behind one shared address share it.
- The sources see the rounded position and our server's address, not the user's.
- An app must show the attribution and that boundaries are approximate.
- A new PAD-US release that renames fields or the service makes the source fail visibly.
