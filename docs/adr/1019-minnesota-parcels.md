# ADR-1019: Minnesota metro parcels come from the Metropolitan Council's regional dataset

- **Status:** Accepted; turned on by the owner on 2026-12-25
- **Date:** 2026-12-24

## Context

ADR-0002 requires each source's terms to be checked before it ships. The use is the one of ADR-1008: a public app that shows owner names through our own server with a cache. Everything below was read on 2026-12-24.

### The publishers' terms: open

- **Metropolitan Council and Geospatial Commons.** The [dataset page](https://gis.data.mn.gov/maps/136b28bd0d874076b702ca55b9aafffc/about) names our service. Its [license field](https://www.arcgis.com/sharing/rest/content/items/136b28bd0d874076b702ca55b9aafffc?f=json) says "None. This dataset is public domain under the Minnesota Government Data Practices Act", and its [metadata](https://www.arcgis.com/sharing/rest/content/items/136b28bd0d874076b702ca55b9aafffc/info/metadata/metadata.xml?format=default&output=html) repeats this for access and use constraints. MetroGIS says the data is [collected quarterly](https://metrogis.org/how-do-i-get/parcel-data/), in January, April, July and October.
- **Hennepin.** The [open data page](https://gis-hennepin.hub.arcgis.com/pages/open-data) offers data "free of charge and without need for a license"; the [parcels](https://www.arcgis.com/home/item.html?id=7975aabf6e1e42998a40a4b085ffefdf) come "AS IS", "not suitable for legal, engineering or surveying purposes". The [board resolution](https://metrogis.org/media/kbnmw1qj/hennepincountyresolution_2014_02_11.pdf) of 2014 agrees. An [older page](https://www.hennepincounty.gov/services/property/property-maps-data/section-maps-current-historic) still calls users of digital parcel data "licensees".
- **Dakota.** The [GIS data page](https://dakotacountymn.gov/residents/home-property/gis-data) gives data "without fees or use restrictions", as is. Whoever passes it on "must provide a copy of this disclaimer and the accompanying metadata". The [board resolution](https://metrogis.org/media/w04ptzvs/dakotacountyresolution_2014_03_25.pdf) is of 2014.
- **Ramsey.** The [board request and draft resolution](https://metrogis.org/media/x2nlvemu/ramseycountyresolution_2014_02_11.pdf) of 2014 give access "without fees or user licenses, subject to a data disclaimer". The county's [data page](https://www.ramseycounty.us/your-government/open-government/research-data) links the Commons; no disclaimer text was found.

None says anything about showing owner names, caching, or querying the service from another app.

### Minnesota law on withholding details: unsettled

- [Minn. Stat. 480.40](https://www.revisor.mn.gov/statutes/cite/480.40) forbids any "person, business, association, or government entity" to knowingly publish a judicial official's personal information online, which includes the home address. It excludes "publicly available information", such as what government records lawfully make available.
- [480.45](https://www.revisor.mn.gov/statutes/cite/480.45) gives 30 days to remove it after a sworn affidavit. The exception for real property records covers only government entities and postings that a statute requires, so this app may not be excepted.
- [480.50](https://www.revisor.mn.gov/statutes/cite/480.50) and, for the Safe at Home programme, [13.045](https://www.revisor.mn.gov/statutes/cite/13.045) let people have their data in property records withheld by a county or another government body. Those notices do not reach us. What a county withholds is gone here only after the next quarterly release.

An owner's name at a point can amount to a home address. Whether that is covered is a legal question, and there is no way yet to receive or apply a request.

## Decision

**On by default.** `mn-metro-parcels` is an id for `LAND_SOURCES` and part of its default. It was off at first because of the questions above. On 2026-12-25 the owner of the project decided that it is on and that owner names are shown.

**Layers.** Only layers 2 (Dakota), 3 (Hennepin) and 4 (Ramsey) of the seven are used. A layer is asked when the point lies in the extent of its parcels, which the service gave on 2026-12-24 (`returnExtentOnly`, in WGS 84), plus 0.01 degrees, about a kilometre. No parcel lies outside its layer's extent, so no owner is missed at a county line, which a simplified county outline could not promise. The price is a needless request where the boxes overlap. In a neighbouring county that is not enabled the answer is "unknown".

**Failures.** If one layer fails, the source has failed.

**Date and attribution.** Unlike the sources of ADR-1008, this service publishes neither. The date is the newest `EXP_DATE` (export date) of the layer, and the oldest of these when several layers are asked. The attribution is fixed text with the counties' disclaimer and links to the dataset page and Dakota's disclaimer.

**Fields.** Parcel number, the two owner lines, county, municipality and export date. The second line is mostly another owner, sometimes the rest of the first. What follows "C/O", "ATTN" or "PO BOX", and a second line that starts with a digit, are mailing details and are dropped.

**Public owners.** `public: true` is set beside the raw names when every name matches a list of whole names, or is the city or town that the parcel lies in. Whole names, because "CITY OF LAKES COMM LAND TRST" is a private trust. Ramsey's `OWNERSHIP` category is not used: it is "Municipal" or "State" on some parcels with a private owner, and the other two counties do not fill it in. Absent means not known, never private.

**Read-only.** The service advertises editing. The client can only read a layer's description and use `/query`.

**Cache.** An hour, for the reason ADR-1008 gives for Wisconsin.

## Consequences

- Many public owners lack the flag, for example "CSP COMO PARK PR33063". The list can grow.
- Dakota has one polygon for a condominium; its units are only in a separate points dataset, so their owners are not found.
- Parcels that grow beyond the margin in a later release would be missed there. The extents need a look when the dataset changes.
- No marker for a withheld owner was found in the data; such a name is expected to be blank, and is then not known rather than withheld (ADR-1135).
