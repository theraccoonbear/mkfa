# ADR-1133: A statewide Minnesota parcel compilation exists and could cover counties outside the metro

- **Status:** Accepted on 2026-12-27 (Option 2); implemented as `mn-statewide-parcels` in #143
- **Date:** 2026-12-26

## Decision

On 2026-12-27 the owner of the project accepted Option 2: the compilation becomes a second source, `mn-statewide-parcels`, for counties outside the Metropolitan Council source whose owner fields a recorded sample shows to be filled; `mn-metro-parcels` stays for the metro counties. The questions on terms and law below are tracked in the release-readiness issue #140 and do not block the adapter. This departs from ADR-0002, which has each source's terms checked and recorded before it ships.

## Implementation (#143)

Measured on 2026-12-27 in [docs/research/mn-parcel-completeness.md](../research/mn-parcel-completeness.md).

- **Counties.** 31 counties are enabled: those in the compilation, outside the seven metro counties, whose `owner_name` is empty on at most 10% of parcels. 22 counties leave it empty on 90% or more and are not enabled. The seven metro counties are left out whichever of them `mn-metro-parcels` serves (three on 2026-12-27, seven with #137), so no point has two answers.
- **Coverage.** `covers()` is true within the extent of an enabled county's parcels plus 0.01 degrees, as in ADR-1019; it only spares requests. The county code `co_code` of each parcel decides: parcels of other counties are dropped, so a county outside the compilation, one with empty owner fields or a metro county answers "unknown" here.
- **Date.** Layer 1 has one row per county for all 87, with `acqdate`, the day MnGeo acquired the county's data; it is read once an hour (`ArcgisLayer.rows`). The answer's date is the oldest `acqdate` of the enabled counties around the point; a record's date is its `exp_date` where filled, otherwise its county's `acqdate`. A county without one fails the source.
- **Owners.** The rules of ADR-1019, plus: the whole values in `UNKNOWN_OWNER` (`packages/core/src/land/fields.ts`, ADR-1008), such as "Unknown Owner" and "Unknown, No Patent of Record", are no name; "%" starts a care-of line; Wabasha's lines joined by " | " are further owners. A second line that starts with a digit is dropped.
- **Public owners.** `isPublicBody` of ADR-1019 first, then whole names found in the enabled counties (`minnesota-statewide-public-bodies.ts`), and the county or city that the parcel lies in. Where `ctu_name` is empty, the postal community `postcomm` stands in for the city.
- **Attribution.** Fixed text with the dataset page and MnGeo's disclaimer.

## Context

ADR-1019 covers Dakota, Hennepin and Ramsey Counties through the Metropolitan Council's service; elsewhere in Minnesota a point is "unknown" (ADR-0002). Issue #133 asks whether a statewide source can reach further, under the use of ADR-1008: a public app that shows owner names through our own server with a cache. Everything below was read on 2026-12-26 unless noted. Nothing in this ADR is an adapter; it is research.

### What exists and who runs it

MnGeo (the Minnesota Geospatial Information Office) publishes [Parcels, Compiled from Opt-In Open Data Counties, Minnesota](https://gis.data.mn.gov/maps/69148d3959194a05a23964cc60f6517b) through the Minnesota Geospatial Commons (dataset identifier `plan_parcels_open`). Its [metadata](https://mnatlas.org/metadata/plan_parcels_open.html) names MnGeo as publisher, dated 2026-04-30. It is a snapshot assembled from county files: each quarter MnGeo maps county fields to the [GAC parcel data standard](https://mn.gov/mngeo/gis-data-and-maps/standards/parcel/) with its own scripts, a "best effort" in the words of the [item description](https://www.arcgis.com/sharing/rest/content/items/69148d3959194a05a23964cc60f6517b?f=json).

### Which counties take part

The two descriptions disagree by one county.

- The metadata's abstract says 59 counties and lists 59. The item description says "60 counties" and lists the same 59 plus Dodge. The item's tags also include Dodge. Which is current is not established; Dodge is treated as not included until the service shows its parcels.
- The 59 of the metadata (59 of 87): Aitkin, Anoka, Becker, Benton, Big Stone, Carlton, Carver, Cass, Chippewa, Chisago, Clay, Clearwater, Cook, Crow Wing, Dakota, Douglas, Fillmore, Grant, Hennepin, Houston, Isanti, Itasca, Jackson, Koochiching, Lac qui Parle, Lake, Lake of the Woods, Lyon, Marshall, McLeod, Mille Lacs, Morrison, Mower, Murray, Norman, Olmsted, Otter Tail, Pennington, Pipestone, Polk, Pope, Ramsey, Red Lake, Renville, Rice, Scott, Sherburne, St. Louis, Stearns, Steele, Stevens, Traverse, Wabasha, Waseca, Washington, Wilkin, Winona, Wright, Yellow Medicine.
- Not in it (28, computed against the 87 counties, with Dodge counted as absent): Beltrami, Blue Earth, Brown, Cottonwood, Dodge, Faribault, Freeborn, Goodhue, Hubbard, Kanabec, Kandiyohi, Kittson, Le Sueur, Lincoln, Mahnomen, Martin, Meeker, Nicollet, Nobles, Pine, Redwood, Rock, Roseau, Sibley, Swift, Todd, Wadena, Watonwan.
- Participation is by opt-in. The metadata says that not every county marked open in the separate "Status of Free and Open Public Geospatial Data" dataset has opted in, and the description says a county can join by asking the Open Data Subcommittee of the Geospatial Advisory Council's Parcels and Land Records Committee.
- Of the 59, seven are the metro counties (Anoka, Carver, Dakota, Hennepin, Ramsey, Scott, Washington), so 52 lie outside the metro. ADR-1019 serves three of the seven, so the compilation adds 56 counties to those three, of which 52 are outside the metro.

### How it is served

- An [ArcGIS Server feature service](https://enterprise.gisdata.mn.gov/aghost/rest/services/us_mn_state_mngeo/plan_parcels_open/FeatureServer) (version 11.5), read with `?f=json` for the service, layer 0 and layer 1 on 2026-12-26. Capabilities are `Query,Extract`, so it cannot be edited. `maxRecordCount` is 2000; query formats are JSON, GeoJSON and PBF; statistics and pagination are supported.
- Layer 0, "Open Parcels In Minnesota", is polygons in UTM zone 15 (WKID 26915). The item's WGS 84 extent is [-97.23, 43.50] to [-89.53, 49.37].
- Layer 1, "Open Parcels Metadata Layer", is polygons with `countyfips`, `countyname`, `rundate`, `acqdate`, `notes`, `data_url`, `viewer_url` and `gac_open_approval`. It looks like a per-county record of when the data was acquired. One query of its rows timed out (25 s) on 2026-12-26 and was not repeated; its contents, and whether its geometry is a county outline, are unverified.
- Downloads are File Geodatabase and GeoPackage only; a shapefile is not offered because the dataset is too large for that format ([item description](https://www.arcgis.com/sharing/rest/content/items/69148d3959194a05a23964cc60f6517b?f=json)).
- No rate or usage limit was found on the pages read. Unverified.

### Schema

From the [metadata](https://mnatlas.org/metadata/plan_parcels_open.html) and the layer's field list:

- **Owner names present:** `owner_name` and `owner_more` (100 characters each), `tax_name`, owner address lines `own_add_l1` to `own_add_l4`, and taxpayer address lines `tax_add_l1` to `tax_add_l4`. The metadata states "Not all attribute fields are populated by each county." Which participating counties leave the owner fields blank was not established; this needs a recorded sample per county before use.
- **Redaction:** no marker was found in the documentation. A withheld owner is expected to be blank, as in ADR-1019. The description records that the Murray County owner name field was corrected on 2026-09-02, which shows that the mapping of owner fields is a source of errors.
- **Parcel id:** `county_pin` and `state_pin`. **Place:** `co_name`, `co_code`, `ctu_name` (city or township), `ctu_id_txt`, `postcomm`. The metadata lists `ctu_name`, `ctu_id_txt`, `exp_date`, `n_standard` and `acres_poly` as not strictly conforming to the standard.
- **Land use and exemption:** `useclass1` to `useclass4`, `multi_uses`, `tax_exempt`, `xuseclass1` to `xuseclass4` and `ownership`. The metadata says the use classes are "consistent within a county" but "not standardized between counties". No coded-value domains are defined on any field of layer 0. So these fields do not give a statewide public-land flag; ADR-1019 already found Ramsey's `ownership` unreliable. Their usefulness for `public: true` is unverified.
- **Other:** assessed values, sale data, building data, PLSS fields, `edit_date`, `exp_date`. A county may provide different fields in different quarters, `OBJECTID` is not stable between quarters, and geometries are neither edge-matched nor checked for duplicates. Parcels with invalid geometry are left out.
- **Dates:** the metadata says date fields are sometimes empty after a vendor change, and gives `exp_date` as the authoritative currentness where it is filled.
- **Geometry:** one polygon record per parcel; several parcels may overlap at a point, as with condominiums.

### Update frequency

Quarterly, per the [metadata](https://mnatlas.org/metadata/plan_parcels_open.html) and the item. The source date of each county's data "may vary". The layer has no `copyrightText` and no `editingInfo` (read on 2026-12-26), so `ArcgisLayer.info()` would fail with "source gives no date". The date would come from `exp_date` (as in ADR-1019) or from `acqdate` of layer 1, per county.

### Terms of use

- The metadata gives access constraints "None" and use constraints "None", and links the [MnGeo disclaimer](https://www.mngeo.state.mn.us/chouse/disclaimer.html): the data is provided "AS IS" with no guarantee of accuracy, currency or fitness, and "This dataset is NOT suitable for accurate boundary determination."
- The item's license field differs: "Please view MnGeo's data disclaimer: https://mn.gov/mngeo/gis-data-and-maps/disclaimer.jsp. Users should consult county websites for original county data". That page redirected to a bot challenge when fetched on 2026-12-26 and was not read. Its terms on redistribution and public use are unverified.
- The compilation does not restate the counties' own terms. The metro counties' terms are in ADR-1019. For the other counties the terms were not checked one by one. The MnGeo [property page](https://mn.gov/mngeo/gis-data-and-maps/info-by-topic/land-ownership/property.jsp) lists all 87 counties with links to data or a map viewer, says parcel boundary data and ownership records are "maintained at the county level", and gives no license.
- Nothing read says anything about showing owner names, caching or querying the service from another app.

### Minnesota law on owner names

ADR-1019 covers [Minn. Stat. 480.40, 480.45 and 480.50](https://www.revisor.mn.gov/statutes/cite/480.40) and 13.045; that analysis applies unchanged: an owner's name at a point can amount to a home address of a judicial official, and the exception of 480.45 for property records may not cover this app.

New on 2026-12-26, from [Minn. Stat. 13.045](https://www.revisor.mn.gov/statutes/cite/13.045): a Safe at Home participant files a real property notice with the county recorder; a government entity "must not disclose the program participant's identity data in conjunction with the property" in its real property records, with exceptions including assessment and taxation. The recorder notifies the county's responsible authority. This reaches the counties and, through their next file, the compilation; it does not reach us. With a quarterly compilation of county files whose source dates vary, a withheld name can stay in the service and in our one-hour cache for a quarter or more. The metro service has the same lag; here it is longer and uneven between counties.

[Minn. Stat. 13.51](https://www.revisor.mn.gov/statutes/cite/13.51) (assessor data) classifies sales sheet and income-property data as private or nonpublic. It does not say whether owner names are public; no statement either way was found. Owner names being public data under the Data Practices Act is therefore an inference from the state publishing them, not a verified rule.

### What the other counties offer

For the 28 counties outside the compilation, the MnGeo property page links one of: a county open data hub, an ArcGIS Online viewer, a Beacon (Schneider) viewer or a link viewer; for Blue Earth, Cottonwood and Faribault only a parcel map without a data download. The page lists no REST endpoints. A county's own ArcGIS service, where one exists, would need its own adapter and terms check, a per-county cost that ADR-1019 paid for three counties. PAD-US (ADR-1008) answers public land, not owners, everywhere. The [Government-Owned Lands of Minnesota](https://storymaps.arcgis.com/stories/eef46c24ec464ae2817bffb9e57c0c8a) story map appeared in a search; its data was not read and is unverified.

## Options

1. **Do not.** Keep the three metro counties. No new legal exposure; most of the state stays "unknown".
2. **Adopt in part.** Add the compilation as a second source, `mn-statewide-parcels`, limited to counties outside ADR-1019 whose owner fields were found populated in a recorded sample, and keep `mn-metro-parcels` for Dakota, Hennepin and Ramsey.
3. **Adopt fully.** Use the compilation for all 59 counties and retire the source of ADR-1019.

## Recommendation

**Option 2, after the owner decides the open questions below.**

- The compilation is one service with one schema, open metadata and the most permissive terms found ("None"). It adds up to 52 counties outside the metro with one adapter. Against that: it is a quarterly snapshot with uneven county dates, its owner fields are only sometimes filled, and its legal footing for a public app is as unsettled as that of ADR-1019.
- Keep the Met Council service for the three counties: it is the origin of those counties' data, and the compilation adds a step. The compilation's copies of Dakota, Hennepin and Ramsey must not be asked for the same point, or an owner is shown twice.
- **Coverage must be exact.** "Unknown" must stay honest: the source covers a point only in a participating county with owner fields filled. A bounding box would answer "no parcel" in a non-participating county inside it. It needs county outlines (layer 1, if its geometry is county outlines; unverified) or outlines of our own, and failing to know the county must not give "unknown".

## How it would fit `ArcgisLayer`

- `at()` works as it is: a POST to `/query` with a WGS 84 point (`inSR 4326`), `where=1=1`, `spatialRel=esriSpatialRelIntersects`. The service holds UTM data; reprojection of the `outSR 4326` outline parameters was not tested. The service is read-only (`Query,Extract`).
- **Field names are lower case** in this layer (`owner_name`), and `at()` reads `attributes[field]` by the requested name, so the upper-case names of ADR-1019 would not match.
- **Date and attribution:** `info()` cannot be used, as above. Use `latest('exp_date')` (statistics are supported; response time on a statewide layer was not measured) or a per-county `acqdate` from layer 1, and fixed attribution text with the disclaimer links, as in ADR-1019. If `exp_date` is empty, the lookup has no date and should fail visibly, not guess.
- **Fields:** `county_pin`, `owner_name`, `owner_more`, `co_name`, `ctu_name`, `exp_date`, and none of the address, tax or value fields. The owner rules of ADR-1019 (drop "C/O", "ATTN", "PO BOX" and a second line that starts with a digit) must be checked per county, as county mappings differ.
- **Public owners:** by name, as in ADR-1019. `tax_exempt`, `useclass` and `ownership` are not used until a per-county study shows what they mean.
- **Size and limits:** a point query returns few records; 512 kB and 2000 records are not at risk. ArcGIS errors with HTTP 200 are already handled by the client. Rate limits are unknown.
- **Cache:** an hour, as in ADR-1008 and ADR-1019.

## Open questions

1. Is showing owner names for a point, from a quarterly compilation, within Minn. Stat. 480.40 to 480.50 and 13.045 for these counties? Not settled for the metro either (ADR-1019). The owner accepted that for the metro on 2026-12-25; extending it to up to 52 more counties is a new decision. Tracked in #140.
2. Does the MnGeo disclaimer allow caching and redistribution through our server? The page could not be read here. Tracked in #140.
3. Which of the 52 counties fill `owner_name`? The documentation does not say. Answer with one recorded sample per county, taken by hand and replayed in tests (no test calls a live service). Answered in #143: 31 of the 53 outside the metro, Dodge included.
4. Dodge: included or not? Answered in #143: layer 0 has 12,364 parcels of Dodge.
5. What are the county outlines for coverage, and does layer 1 carry them? Answered in #143: layer 1 has polygons and one row for each of the 87 counties; coverage uses the county code of each parcel instead.
6. Is there a way to take in a removal request faster than the quarterly cycle (shared with ADR-1019)? Tracked in #140.
7. Does `exp_date` hold up per county, given the vendor change that empties date fields? Answered in #143: it is empty in 49 of the 60 counties; the acquisition date of layer 1 is used.

## Proposed follow-up issues

- Study of owner-field fill per participating county from recorded samples, with the list of counties to enable.
- Adapter `mn-statewide-parcels` with county coverage, after this ADR is accepted.
- Terms check of the MnGeo disclaimer and of the counties on the list (#140).
- Whether the other counties' own services merit adapters, county by county.

## Sources

All accessed 2026-12-26.

- [Compiled parcels, item page](https://gis.data.mn.gov/maps/69148d3959194a05a23964cc60f6517b)
- [Item JSON](https://www.arcgis.com/sharing/rest/content/items/69148d3959194a05a23964cc60f6517b?f=json): description, tags, license field, service URL
- [Metadata](https://mnatlas.org/metadata/plan_parcels_open.html): publisher, county list, fields, constraints, known issues
- [Service](https://enterprise.gisdata.mn.gov/aghost/rest/services/us_mn_state_mngeo/plan_parcels_open/FeatureServer), [layer 0](https://enterprise.gisdata.mn.gov/aghost/rest/services/us_mn_state_mngeo/plan_parcels_open/FeatureServer/0?f=json), [layer 1](https://enterprise.gisdata.mn.gov/aghost/rest/services/us_mn_state_mngeo/plan_parcels_open/FeatureServer/1?f=json): read with `f=json` only
- [MnGeo parcel data standard](https://mn.gov/mngeo/gis-data-and-maps/standards/parcel/)
- [MnGeo property page](https://mn.gov/mngeo/gis-data-and-maps/info-by-topic/land-ownership/property.jsp)
- [Minn. Stat. 13.045](https://www.revisor.mn.gov/statutes/cite/13.045), [13.51](https://www.revisor.mn.gov/statutes/cite/13.51), [480.40](https://www.revisor.mn.gov/statutes/cite/480.40)
- [MnGeo disclaimer](https://mn.gov/mngeo/gis-data-and-maps/disclaimer.jsp): not read, bot challenge

## Consequences if adopted

- Up to 52 more counties answer with an owner; the rest stay "unknown".
- One more source, with a quarterly lag and uneven fields; each county's fill must be rechecked as quarters change fields.
- Another set of owner names is shown whose withdrawal is not in our hands.
