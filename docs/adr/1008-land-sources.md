# ADR-1008: PAD-US and the Wisconsin parcels are the first land sources

- **Status:** Accepted; the Wisconsin parcels were turned on by the owner on 2026-12-25; redacted owner names are withheld rather than absent by ADR-1135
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

**Sources.** `LAND_SOURCES` lists the sources to ask; the default is all of them. The Wisconsin parcels were off at first because of the terms above. On 2026-12-25 the owner of the project decided that they are on and that owner names are shown.

**Interface.** An adapter says where it can have data and answers a point with the source's date, its attribution and all records there (`packages/core/src/land/source.ts`). It may ask several layers. Date and attribution come from the service itself, so they follow a new release.

**Endpoint.** `POST /land/lookup` with `{"lat", "lon"}`, because proxies log URLs. The sources are asked by POST as well. Per covering source the answer is `match` with every overlapping record, `unknown`, or `failed`. No covering source gives an empty list, which also means unknown.

**Records.** Names stay as the source spells them. Empty, padded and redacted values ("NOT AVAILABLE" in Wisconsin) are absent; so are PAD-US's "Unknown", and "Designation" in place of an owner. A redacted owner name also sets `withheld` on the owner (ADR-1135). Wisconsin owner fields that hold only a placeholder for an owner nobody knows are absent too (#154): `UNKNOWN_OWNER` in `packages/core/src/land/fields.ts` lists the values found in the data on 2026-12-27. Only whole values are matched, so that a name containing such a word stays; a spelling that is not listed is still shown as a name. PAD-US's free-text local names and Wisconsin's mailing addresses are not used. `category` must be shown: an easement or a proclamation boundary can cover private land.

**Public owners in Wisconsin.** The [V12 schema documentation](https://www.sco.wisc.edu/parcels/data/assets/V12/V12_Wisconsin_Statewide_Parcels_Schema_Documentation.pdf) defines `AUXCLASS` X1 as federal, X2 as state and X3 as county exempt land, W4 as county forest crop land and X4 as "Other exempt". `PROPCLASS` holds only the classes of taxable land. On 2026-12-25 the live data did not bear the definitions out: in Dane, Columbia and Sauk Counties X1 to X3 also stood on parcels of companies and private persons, and the State Capitol had none of them. So a class alone never sets `public: true`. A name does, when every owner's name is on a list of whole names, or is the county or municipality that the parcel lies in. In the classes X1, X2, X3 and W4 the beginning of a government name is enough, such as "WIS DEPT", unless the name also has a word such as "LLC", "TRUST" or "SOCIETY". Absent means not known, never private.

**Failures.** 6 s per source, 512 kB per response, no redirects. An answer that is malformed, incomplete or an error is a failure, never "unknown": the Wisconsin service sends errors with HTTP 200 and an empty message.

**Cache.** In memory, 1000 answers per source, at positions rounded to about a metre. Neither publisher sets a limit. PAD-US is kept for a day, since it changes about yearly; Wisconsin for an hour, so that a name the state removes is soon gone here too. Failures are not kept.

**Rate limit.** 30 lookups a minute and 500 a day per client address, or per /64 for IPv6, counted in memory. Behind a proxy every client has the proxy's address and shares one limit, unless `TRUSTED_PROXIES` names the proxy; only then is `X-Forwarded-For` read. The proxy must append the address it sees, or clients can invent theirs.

## Consequences

- Many public owners in Wisconsin lack the flag, for example a city's land outside the city, or school districts. They are shown by name. The lists can grow.
- Counts and cache belong to one process: a restart clears them and each further instance adds its own.
- The limit does not stop someone with many addresses, and people behind one shared address share it.
- The sources see the rounded position and our server's address, not the user's.
- An app must show the attribution and that boundaries are approximate.
- How many Wisconsin counties are present and which withhold names was measured on 2026-12-27: all 72 are, and Kenosha and Dane hold 98% of the withheld names (`docs/research/wi-parcel-completeness.md`).
- A new PAD-US release that renames fields or the service makes the source fail visibly.
