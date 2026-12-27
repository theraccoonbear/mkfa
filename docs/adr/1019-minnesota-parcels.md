# ADR-1019: Minnesota metro parcels come from the Metropolitan Council's regional dataset

- **Status:** Accepted; turned on by the owner on 2026-12-25; all seven counties from 2026-12-27
- **Date:** 2026-12-24

## Context

ADR-0002 requires each source's terms to be checked before it ships. The use is the one of ADR-1008: a public app that shows owner names through our own server with a cache. Everything below was read on 2026-12-24.

### The publishers' terms: open

- **Metropolitan Council and Geospatial Commons.** The [dataset page](https://gis.data.mn.gov/maps/136b28bd0d874076b702ca55b9aafffc/about) names our service. Its [license field](https://www.arcgis.com/sharing/rest/content/items/136b28bd0d874076b702ca55b9aafffc?f=json) says "None. This dataset is public domain under the Minnesota Government Data Practices Act", and its [metadata](https://www.arcgis.com/sharing/rest/content/items/136b28bd0d874076b702ca55b9aafffc/info/metadata/metadata.xml?format=default&output=html) repeats this for access and use constraints. MetroGIS says the data is [collected quarterly](https://metrogis.org/how-do-i-get/parcel-data/), in January, April, July and October.
- **Hennepin.** The [open data page](https://gis-hennepin.hub.arcgis.com/pages/open-data) offers data "free of charge and without need for a license"; the [parcels](https://www.arcgis.com/home/item.html?id=7975aabf6e1e42998a40a4b085ffefdf) come "AS IS", "not suitable for legal, engineering or surveying purposes". The [board resolution](https://metrogis.org/media/kbnmw1qj/hennepincountyresolution_2014_02_11.pdf) of 2014 agrees. An [older page](https://www.hennepincounty.gov/services/property/property-maps-data/section-maps-current-historic) still calls users of digital parcel data "licensees".
- **Dakota.** The [GIS data page](https://dakotacountymn.gov/residents/home-property/gis-data) gives data "without fees or use restrictions", as is. Whoever passes it on "must provide a copy of this disclaimer and the accompanying metadata". The [board resolution](https://metrogis.org/media/w04ptzvs/dakotacountyresolution_2014_03_25.pdf) is of 2014.
- **Ramsey.** The [board request and draft resolution](https://metrogis.org/media/x2nlvemu/ramseycountyresolution_2014_02_11.pdf) of 2014 give access "without fees or user licenses, subject to a data disclaimer". The county's [data page](https://www.ramseycounty.us/your-government/open-government/research-data) links the Commons; no disclaimer text was found.

None says anything about showing owner names, caching, or querying the service from another app.

### The other four counties' terms: open, with a disclaimer that asks for indemnity

Read on 2026-12-27. Every county adopted the free and open data resolution that MetroGIS [lists](https://metrogis.org/about-metrogis/free-and-open-data/), each publishing its data "available for download by anyone at no cost, subject to accepting the terms of the data disclaimer". The regional dataset's [metadata](https://www.arcgis.com/sharing/rest/content/items/136b28bd0d874076b702ca55b9aafffc/info/metadata/metadata.xml?format=default&output=html) names all seven counties as the developers of the data and recommends that whoever passes the data on includes "a copy of this disclaimer and this metadata"; its access and use constraints stay "None".

- **Anoka.** [Resolution 2014-TR11](https://metrogis.org/media/va2b5rig/anokacountyresolution_2014_04_22.pdf) of 2014. The county's [data page](https://www.anokacountymn.gov/1990/Data-Downloads) says there is no cost and no signed licence, but downloads from it follow a disclaimer: "not suitable for legal, engineering or surveying purposes", as is, and the user "agrees to defend, indemnify, and hold harmless Anoka County" against claims that arise out of the user's access.
- **Carver.** [Resolution](https://metrogis.org/media/1qvjjulf/carvercountyresolution_2014_04_01.pdf) of 2014. The county's [open data parcels](https://www.arcgis.com/home/item.html?id=e2458486f6324a22a61aa4f3f241dacc) carry the same kind of disclaimer, in which the user "by using this data in any way expressly waives all claims, and agrees to defend, indemnify, and hold harmless Carver County". The county's web site refused automated reading (HTTP 403), so its pages were not read.
- **Scott.** [Resolution 2015-204](https://metrogis.org/media/f03exdec/scottcountyresolution_2015_10_1.pdf) of 2015: data "for free and without license". The county's [parcels](https://www.arcgis.com/home/item.html?id=07feb1aed9364b1a9900fe0ec6f93929) carry a disclaimer in which the user "agrees to defend, indemnify, and hold harmless Scott County". The county's web site refused automated reading (HTTP 403).
- **Washington.** [Resolution 2014-143](https://metrogis.org/media/jjrf5z10/washingtoncountyresolution_2014_11_18.pdf) of 2014. The county's [survey data page](https://www.washingtoncountymn.gov/556/Survey-Data) says its parcel polygons "are available for free download at the Minnesota Geospatial Commons website". Its older [parcel metadata page](https://www.washingtoncountymn.gov/1606/Parcel-Data) still says "All users of the digital parcel data are licensees" and that fees are charged, as Hennepin's older page does.

The indemnity clauses are part of the counties' own download terms; the regional dataset, which this source reads, repeats none of them. None of the four asks, as Dakota does, that its disclaimer go with data that is passed on.

### Minnesota law on withholding details: unsettled

- [Minn. Stat. 480.40](https://www.revisor.mn.gov/statutes/cite/480.40) forbids any "person, business, association, or government entity" to knowingly publish a judicial official's personal information online, which includes the home address. It excludes "publicly available information", such as what government records lawfully make available.
- [480.45](https://www.revisor.mn.gov/statutes/cite/480.45) gives 30 days to remove it after a sworn affidavit. The exception for real property records covers only government entities and postings that a statute requires, so this app may not be excepted.
- [480.50](https://www.revisor.mn.gov/statutes/cite/480.50) and, for the Safe at Home programme, [13.045](https://www.revisor.mn.gov/statutes/cite/13.045) let people have their data in property records withheld by a county or another government body. Those notices do not reach us. What a county withholds is gone here only after the next quarterly release.

An owner's name at a point can amount to a home address. Whether that is covered is a legal question, and there is no way yet to receive or apply a request.

## Decision

**On by default.** `mn-metro-parcels` is an id for `LAND_SOURCES` and part of its default. It was off at first because of the questions above. On 2026-12-25 the owner of the project decided that it is on and that owner names are shown.

**Layers.** All seven layers of the service are used: 0 "Anoka County Parcels", 1 "Carver County Parcels", 2 "Dakota County Parcels", 3 "Hennepin County Parcels", 4 "Ramsey County Parcels", 5 "Scott County Parcels" and 6 "Washington County Parcels", as the service names them. Until 2026-12-27 only layers 2, 3 and 4 were. A layer is asked when the point lies in the extent of its parcels, which the service gave (`returnExtentOnly`, in WGS 84) on 2026-12-24 for layers 2 to 4 and on 2026-12-27 for the others, plus 0.01 degrees, about a kilometre. No parcel lies outside its layer's extent, so no owner is missed at a county line, which a simplified county outline could not promise. The price is a needless request where the boxes overlap. Outside the seven counties, such as across the St. Croix in Wisconsin, the answer is "unknown".

**Failures.** If one layer fails, the source has failed.

**Date and attribution.** Unlike the sources of ADR-1008, this service publishes neither. The date is the newest `EXP_DATE` (export date) of the layer, and the oldest of these when several layers are asked. The attribution is fixed text with the counties' disclaimer and links to the dataset page and Dakota's disclaimer.

**Fields.** Parcel number, the two owner lines, county, municipality and export date. The second line is mostly another owner, sometimes the rest of the first. What follows "C/O", "ATTN" or "PO BOX", and a second line that starts with a digit, are mailing details and are dropped. All seven layers have the same fields. Carver leaves `OWNER_NAME` and `OWNER_MORE` blank on every parcel, in the regional dataset and in its own open data alike, and fills only `TAX_NAME`, the taxpayer; that is not the owner, so Carver's parcels come without an owner. Anoka, Scott and Washington leave `OWNER_MORE` blank.

**Public owners.** `public: true` is set beside the raw names when every name matches a list of whole names, or is the city or town that the parcel lies in. Whole names, because "CITY OF LAKES COMM LAND TRST" is a private trust. The list holds the spellings found in the layers; Anoka puts the kind of body last ("ANOKA COUNTY OF", "BLAINE CITY OF") and Scott after a comma ("BELLE PLAINE,CITY OF"). Ramsey's `OWNERSHIP` category is not used: it is "Municipal" or "State" on some parcels with a private owner, and Anoka, Carver, Dakota, Scott and Washington do not fill it in. Absent means not known, never private.

**Read-only.** The service advertises editing. The client can only read a layer's description and use `/query`.

**Cache.** An hour, for the reason ADR-1008 gives for Wisconsin.

## Consequences

- Many public owners lack the flag, for example "CSP COMO PARK PR33063". The list can grow.
- Carver's parcels have no owner, and a point there never answers who owns it.
- Near county lines up to three layers are asked, and a failure of any of them fails the answer.
- Dakota has one polygon for a condominium; its units are only in a separate points dataset, so their owners are not found.
- Parcels that grow beyond the margin in a later release would be missed there. The extents need a look when the dataset changes.
- No marker for a withheld owner was found in the data; such a name is expected to be blank, and is then not known rather than withheld (ADR-1135).
