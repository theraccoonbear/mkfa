# Where the kind and position of a saved place come from

Measured on 2027-01-01 for #208. The area is Wisconsin and Minnesota; for the whole US there is only a calculated size. The design that follows from the figures is proposed in [ADR-1208](../adr/1208-place-data.md).

**Measured** means counted in data that was read or from answers of a service. **Calculated** means worked out from those figures and a stated assumption. **Read** means stated by the publisher.

## Result

**Go for #209, on four conditions.** Businesses come from Overture Maps, places outdoors from OpenStreetMap, as a prepared file of about 2.6 MB for both states that is part of the app. No outside party learns anything about the saved places.

1. A place is looked up only with a position hint. Names alone gave more wrong places, and 90 of 1,000 names of places elsewhere in the world were "found" in the two states.
2. About a third of the places get no match. They stay visible as "not known" and can be set by hand (#213), which is therefore needed from the start.
3. What was matched is shown with its name and can be corrected. About one answer in ten is wrong.
4. The words of the name count as well as the data: "… State Park" or "… Trailhead" says more than the category in either source.

| 100 places, name and hint, both sources | Number |
|---|---:|
| Right kind and right position | 47 |
| Right kind; several records apart from each other, so no position | 7 |
| Right place, but a neighbour among restaurant, cafe and bar | 5 |
| Wrong place | 3 |
| Right place or near it, wrong kind | 7 |
| No match | 31 |

**The largest remaining risk** is that real lists differ from this sample: small trailheads and natural areas are often missing from every source, and the names here are those of agencies and a travel guide, not Google's.

## The position hint is worse than it looked

The first number in the address of a place, read as the id of an S2 cell, was 154 m off for Wrigley Field. That is not typical.

Ids were taken from published data; no Google page was asked. 1,258 places in Overture in and around the US have a Google Maps address as their website, and many of these addresses also hold the position of the pin. A second, small set is the links to Google Maps in the Simple English Wikipedia and Wikivoyage, compared with the pin or the position of the article. Cells were decoded with `packages/core/src/saved-places/s2.ts`. Measured, in metres; the quantiles leave out what is over 100 km off:

| Places | Ids | Over 100 km off | Within 1 km | Half within | 90% within | 95% within | 99% within |
|---|---:|---:|---:|---:|---:|---:|---:|
| With an address of their own (shops, food, lodging, parks) | 421 | 13 | 149 | 3,046 | 7,308 | 8,768 | 10,828 |
| Of these, food and drink | 155 | 4 | 49 | 3,470 | 7,171 | 7,970 | 9,824 |
| Services, many of which come to the customer | 346 | 45 | 86 | 3,307 | 8,098 | 10,170 | 19,252 |
| Linked by articles: towns, lakes, roads, sights | 96 | 1 | 68 | 426 | 5,665 | 17,014 | 66,234 |

- **Search radius: 12 km.** It covers 99% of the usable hints of places with an address.
- **No hint at all:** 45 more places with an address have `0x0` as their first number, one in ten.
- **Nonsense:** 3% are thousands of kilometres off. Nothing in the number says so.
- Most places in the sample are businesses whose owner entered the address. Few are parks or trailheads, so the error for places to hike is not well known.

## Candidates

Read on 2027-01-01, counts measured.

| | Overture Maps places | Foursquare OS Places | OpenStreetMap |
|---|---|---|---|
| Licence | [CDLA Permissive 2.0; Apache 2.0 for records from Foursquare, CC0 for those from AllThePlaces](https://docs.overturemaps.org/guides/places/) | Apache 2.0, as [Overture states](https://docs.overturemaps.org/attribution/) | [ODbL](https://www.openstreetmap.org/copyright) |
| Credit | The [list of sources](https://docs.overturemaps.org/attribution/), and the text of the CDLA with the data | Notice with the data | "OpenStreetMap", with a link to its licence |
| Access | Files on S3 and Azure, read in parts, no account | [An account and a token](https://docs.foursquare.com/data-products/docs/access-fsq-os-places); the public bucket is no longer used | Extracts by [Geofabrik](https://download.geofabrik.de/) and, as GeoParquet, by [OpenStreetMap US](https://layercake.openstreetmap.us/layers/) ("experimental") |
| Update | [Monthly; each release is removed after 60 days](https://docs.overturemaps.org/release-calendar/) | Not established | Continuous; the files used were of 2026-12-30 |
| Categories | `basic_category` (about 280) and `taxonomy` (about 2,300) | Up to six levels; list not examined | Tags, no fixed list |
| Tested | Yes | No: it needs an account. 87,940 of the 730,004 records for the two states in Overture are from it | Yes |

**The schema of Overture has changed as expected.** `categories` was removed in the release of September 2026, in favour of `basic_category` and `taxonomy`. Breaking changes can come every March, June, September and December. Release 2026-12-16.0, schema 2.1.0, was used.

Named records in Wisconsin and Minnesota, measured:

| | Overture | OpenStreetMap |
|---|---:|---:|
| Restaurants (`basic_category` restaurant; `amenity=restaurant`) | 32,954 | 7,563 |
| Parks | 10,821 | 10,159 |
| Nature reserves | 503 | 3,858 |
| State parks as such | 63 | as `leisure=park` or `nature_reserve` |
| Trails | 703 `hiking_trail` | 530 hiking routes, 6,478 pieces of path with a name |
| Trailheads | no category found | 236 |

Overture has more businesses, but also duplicates, closed ones (14,262 marked as such and left out here) and wrong categories: Camden State Park is a `skate_park`, Minnesota's natural areas are `political_organization`. The publisher [says so](https://docs.overturemaps.org/guides/places/): "duplicates, a high junk rate, and low property completeness".

### Services that are asked per place

None fits. Each would learn the user's saved places one by one, together with the address of the connection.

| Service | What its policy says |
|---|---|
| [Nominatim](https://operations.osmfoundation.org/policies/nominatim/) | At most one request a second for all users of an app together; bulk work discouraged; no personal or confidential data |
| [Overpass](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html) | An app that relies on the public servers as its backend is named as a problem |
| [Photon](https://photon.komoot.io/) | "Extensive usage will be throttled", no guarantee |

### What the ODbL means for a combination

- The [Collective Database Guideline](https://osmfoundation.org/wiki/Licence/Community_Guidelines/Collective_Database_Guideline_Guideline) keeps the share-alike rule off other data as long as each type of feature is taken from one side only. Its counter-example is a list of restaurants completed with those of OpenStreetMap. So **every kind comes from one source**, and Overture is not used to fill gaps of the outdoor kinds without publishing the result under the ODbL.
- The guideline speaks of the same "regional cut". [Another guideline](https://osmfoundation.org/wiki/Licence/Community_Guidelines/Regional_Cuts_-_Guideline) wants such a cut to be at least a country when the source changes *from region to region*. Here it does not: the split is by kind, in all of the area.
- The outdoor file itself is derived from OpenStreetMap and is offered under the ODbL. Since file and script lie in this repository, nothing more has to be offered. The MIT licence covers the code, not the two files; each gets its licence beside it.
- A match on a phone is a lookup of single places and stays there. The [Geocoding Guideline](https://osmfoundation.org/wiki/Licence/Community_Guidelines/Geocoding_-_Guideline) treats single results as insubstantial.
- This is a reading of the guidelines, not legal advice.

## Match rate

### Method

The list is made up. Its 100 places were drawn at random from sources that are not candidates, 55 of them parks and places to hike, 52 in Wisconsin and 48 in Minnesota:

| Group | Places | Reference |
|---|---:|---|
| Trailheads | 12 | Wisconsin's [inventory of trailheads](https://services5.arcgis.com/83GPubpIPhmSrWRQ/arcgis/rest/services/Trailheads/FeatureServer), PAD-US |
| Trails, state parks, natural areas, local parks | 10, 8, 13, 12 | PAD-US 4.1 |
| Restaurants, cafes, bars, lodging, museums | 14, 7, 6, 10, 8 | Listings of the English [Wikivoyage](https://en.wikivoyage.org/) (CC BY-SA 4.0), by section and name |

A second list of 97 places served to choose the threshold, and the 100 were measured only after that. A third one of 1,393 places from the same sources gives firmer figures. The hint of each place is its true position, moved by an error drawn from the 408 measured ones, in a random direction.

Names are compared by their words, without case, accents and small words; rare words count for more. A candidate needs a similarity of 0.75. Records of one name within 1 km are one place, with the kinds of all of them. When they lie further apart, only the kinds that three quarters of them share are taken, and no position. A position is right within 500 m, for areas more: 1 km for a trailhead or local park, 3 km for a natural area, 5 km for a state park, 20 km for a trail.

### Figures

Measured. "Next kind" is the right place with a neighbour among restaurant, cafe and bar.

| 100 places | Right | Kind only | Next kind | Wrong place | Wrong kind | No match |
|---|---:|---:|---:|---:|---:|---:|
| Overture, name and hint | 45 | 7 | 5 | 2 | 7 | 34 |
| Overture, name in the state | 40 | 12 | 5 | 6 | 10 | 27 |
| OpenStreetMap, name and hint | 42 | 6 | 5 | 2 | 2 | 43 |
| OpenStreetMap, name in the state | 42 | 10 | 5 | 5 | 3 | 35 |
| **Both, name and hint** | **47** | **7** | **5** | **3** | **7** | **31** |
| Both, name in the state | 43 | 14 | 5 | 7 | 7 | 24 |

With 100 places, 10 wrong ones mean anything from 5.5% to 17.4% (calculated, 95% interval). The large list agrees:

| 1,393 places | Right | Kind only | Next kind | Wrong place | Wrong kind | No match |
|---|---:|---:|---:|---:|---:|---:|
| Overture, name and hint | 608 | 95 | 86 | 33 | 43 | 528 |
| OpenStreetMap, name and hint | 634 | 75 | 49 | 16 | 36 | 583 |
| **Both, name and hint** | **700** | **92** | **86** | **23** | **44** | **448** |
| Both, name in the state | 613 | 203 | 77 | 43 | 65 | 392 |

Of the 945 answers with both sources and a hint, 67 are wrong (7%), 23 of them in the wrong place.

By group, both sources, name and hint, large list:

| Group | Places | Right | Kind only | Next kind | Wrong place | Wrong kind | No match |
|---|---:|---:|---:|---:|---:|---:|---:|
| State park | 103 | 84 | 10 | 0 | 0 | 2 | 7 |
| Local park | 200 | 126 | 2 | 0 | 0 | 3 | 69 |
| Trail | 91 | 14 | 41 | 0 | 0 | 4 | 32 |
| Natural area | 200 | 102 | 8 | 0 | 1 | 0 | 89 |
| **Trailhead** | 100 | 7 | 4 | 0 | 3 | 5 | **81** |
| Restaurant | 200 | 122 | 11 | 11 | 5 | 10 | 41 |
| Cafe | 56 | 21 | 5 | 17 | 0 | 2 | 11 |
| Bar | 160 | 55 | 3 | 58 | 1 | 13 | 30 |
| Lodging | 200 | 112 | 5 | 0 | 8 | 4 | 71 |
| Museum | 83 | 57 | 3 | 0 | 5 | 1 | 17 |

**When the place itself is not in the data.** Its records were taken out, so that every position found is wrong; a kind can still be right by luck. With both sources, 11 of the 100 places still got an answer with the hint, and 25 with the name alone. On the large list it was 90 of 1,393 (6%) and 357 (26%).

**Places elsewhere.** 1,000 names of places to eat, drink and sleep, and of some museums, from Wikivoyage, outside the two states, were looked up by name alone: 90 were found. Most are chains and plain names.

**Without the telling words.** With "State Park", "Trail", "Trailhead" and "Natural Area" cut off the names of the 43 places to hike in the test list, 20 still got the right kind, 4 a wrong answer, 19 none.

**The threshold.** Both sources, name and hint, on the list of 97 places:

| Similarity | Right | Kind only | Next kind | Wrong place | Wrong kind | No match |
|---|---:|---:|---:|---:|---:|---:|
| 0.5 | 50 | 13 | 5 | 3 | 5 | 21 |
| 0.6 | 47 | 13 | 5 | 2 | 3 | 27 |
| 0.7 | 45 | 12 | 4 | 1 | 3 | 32 |
| **0.75** | 43 | 11 | 3 | 0 | 3 | 37 |
| 0.8 | 39 | 10 | 3 | 0 | 3 | 42 |
| 1 | 35 | 10 | 3 | 0 | 3 | 46 |

A threshold above 0.75 loses matches and avoids no mistake here.

### Typical failures

| Case | Example |
|---|---|
| Not in any source | Beaver Island Trailhead; Hemlock Ravine Scientific and Natural Area; most trailheads |
| The same name nearby | Water Tower Park: another one 5.7 km away |
| A neighbour with almost the same name | Graco Trail is taken for Graco Park; Lincoln Community Forest Woods Road Trailhead for another trailhead of that forest, 2.1 km away |
| Category of the source is wrong or odd | St. James Hotel is an `event_venue`; Morgan Falls and St Peters Dome a `historic_site` |
| Kinds overlap | Chester's Kitchen and Bar: a bar in the reference, a restaurant in Overture |
| Branches of a chain | Same name and kind several times within the radius: the kind is right, the position stays open |
| Without a hint | Holiday Inn Downtown: another one 115 km away; Depot Diner...a Museum becomes the Depot Museum 307 km away |

### What limits these figures

- Names come from agencies and Wikivoyage. Google's can differ. The names of the trailhead inventory are partly internal ("AINL SOUTH TWIN ISLAND TRAILHEAD"), which makes its group look worse than it may be.
- Some Wikivoyage listings are old; a closed business that is missing from a source counts as no match.
- Groups were partly drawn by words in the name, so how often the words alone give the kind cannot be measured for cafes, bars, museums and places to hike. For groups where it can: 56 of 200 restaurants right and 6 wrong, 146 of 200 places of lodging right and none wrong.
- OpenStreetMap may hold data imported from the same agencies as PAD-US. Its figures for parks can therefore be too good.
- Hints for parks may be better than those simulated.

## Kinds

Thirteen kinds, with their categories in `scripts/research/place-data-kinds.mjs`. A place can have several, or none of them (a bank).

| Kind | Source | Holds |
|---|---|---|
| Restaurant | Overture | Restaurants, fast food, diners, food trucks |
| Cafe | Overture | Coffee, bakeries, ice cream and sweets |
| Bar | Overture | Bars, pubs, breweries, wineries, distilleries |
| Shop | Overture | Everything under `shopping` |
| Museum | Overture | Museums and galleries |
| Sight | Overture | Historic sites, monuments, lighthouses, zoos |
| Entertainment | Overture | Theatre, music, cinema, stadiums, amusement parks |
| Lodging | Overture | Hotels, resorts, bed and breakfast, cabins |
| Sport | Overture | Golf, pools, rinks, sports grounds |
| **Place to hike** | OpenStreetMap | See below |
| Park | OpenStreetMap | Parks, playgrounds, dog parks, picnic places |
| Water | OpenStreetMap | Swimming places, marinas, landings |
| Camping | OpenStreetMap | Campgrounds, caravan sites |

Restaurant, cafe and bar overlap so much that a filter for food and drink as a whole should be one tap.

**Place to hike** is:

- `highway=trailhead`; `highway=path` and `bridleway` with a name; routes for hiking;
- `leisure=nature_reserve`, protected areas, national and state parks, forests, conservation land;
- a named pavement, farm track or cycle path **only** when its name says trail;
- a place with any category whose name says state park, state forest, state trail, trailhead, natural area (also "SNA"), nature preserve, wildlife area or refuge, but not "Friends of …", golf, motel or campground.

A plain city park is a **park**, not a place to hike. "Park" is a kind of its own, so both can be chosen. Not every nature reserve has a path: whether one does is not in the data used here.

## Delivery

Measured with one record per name, kinds and place: name, kinds as a bit set, position to about 10 m.

| File | Records | MB | Compressed (gzip), MB |
|---|---:|---:|---:|
| Overture, without outdoor kinds, Wisconsin | 104,519 | 3.95 | 1.25 |
| The same, Minnesota | 89,390 | 3.35 | 1.04 |
| The same, both states | 193,905 | 7.30 | 2.29 |
| The same without shops | 101,186 | 3.86 | 1.22 |
| OpenStreetMap, outdoor kinds, both states | 27,127 | 1.11 | 0.29 |
| **Both files, both states** | **221,032** | **8.41** | **2.58** |

The app is 35.3 MB today (`android-latest`), so this adds about 7%.

**The whole US, calculated: about 70 MB compressed.** The 48 contiguous states have 29 times the business records (7,041,669 to 245,940) and 15 times the named outdoor places (258,614 to 16,819) of these two: 2.29 × 29 + 0.29 × 15. That is too much for the app and fine as one file per state of 1 to 2 MB on average, the largest probably several times that.

| Way | Who learns what | Limits | Verdict |
|---|---|---|---|
| **File in the app** | Nobody anything | Size of the app; data as old as the app | Now, for two states |
| **File per state, downloaded** | The host: an address on the internet and the state | [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits): 1 GB a site, 100 GB a month (soft), about 38,000 downloads of 2.58 MB. [GitHub releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases): 2 GiB a file, no limit on bandwidth | Later, for more states |
| Parts of a file read by area | The host: the areas of the saved places, to some kilometres | As above | Rejected: tells more and saves little |
| Service asked per place | The service: the list | See above | Rejected |

[Cloudflare R2](https://developers.cloudflare.com/r2/pricing/) has 10 GB free and no charge for traffic, but needs an account; it is not needed.

**Upkeep.** A script makes the two files from a pinned release, and the files are kept: Overture deletes a release after 60 days, and OpenStreetMap US replaces its files without a version in the address. Two to four renewals a year are enough to start with (an assumption; how fast the match rate falls was not measured). A change of Overture's categories stops the script instead of producing a file without kinds.

## Outside the area or no match

These are different answers, and the app must not mix them up. The file carries the outlines of the states it covers.

| Hint | Answer |
|---|---|
| Inside an outline | Looked up. Nothing found: **no match** |
| Outside, within 12 km of an outline | Looked up, since the hint can be that far off. Nothing found: **outside the covered area** |
| Further away | Not looked up: **outside the covered area** |
| None, or not a cell id | Not looked up: **position not known** |

All of them are imported, listed and counted as "kind not known" unless the words of the name give a kind, and can be set by hand. Since a file names its states, places outside are looked up again when a state is added.

About 3% of the places in the two states have a nonsense hint and will be called "outside" wrongly. The text should therefore say "seems to be outside".

## Other questions of #208

- **Could this serve the search in #141?** For names of places in the two states, yes, also without a signal. Not for addresses: neither file has any.

## How to repeat it

The reference lists are in `scripts/research/place-data-reference.json`, drawn by `place-data-reference.mjs`. **Wisconsin's inventory of trailheads is not in them:** its terms are a disclaimer and give no permission to pass it on, so its 17 places are listed by number, and `place-data-trailheads.mjs` fetches their names and positions. The figures above include them. PAD-US is in the public domain (ADR-1008). Wikivoyage is under CC BY-SA 4.0; its 90 entries stay under that licence, with the credit in the file. Everything else is made anew, in an empty directory outside the repository:

```
duckdb -f scripts/research/place-data-extract.sql          # DuckDB 2.0.1
node scripts/research/place-id-position.mjs ids.ndjson DUMPS errors.json
node scripts/research/place-data-trailheads.mjs trailheads.json
bzcat DUMP | node scripts/research/place-data-reference.mjs states.ndjson trailheads.json out.json large.json
node scripts/research/place-data-match.mjs DATA scripts/research/place-data-reference.json test
node scripts/research/place-data-size.mjs DATA
```

`routes.json` is the answer of Overpass to one query: `relation[type=route][route~"^(hiking|foot|walking)$"][name]` in the two states, `out tags center`. All steps were repeated on the same day, with `place-data-extract.sql` as one file. The lists, the errors of the hints and the figures for the name alone were the same. Those with a hint differed, by one or two of the 100 places and at most five of the 1,393, because the hints were drawn anew: both sources gave 48, 7, 5, 3, 6 and 31. The draw no longer depends on the order of the rows, so a repetition with the same data gives these. It is research, not a test.

Services asked: the files of Overture and OpenStreetMap US (parts of them), dumps of Wikimedia, PAD-US and the trailhead inventory (about 45 requests), one query to Overpass. Two refused and were not asked again: the API of the English Wikipedia answered 429 after a few requests, and the one of the National Park Service 403, so neither is in the figures.

## What remains unknown

- The match rate on a real list. The first import on a phone will show it; only counts leave the phone, if anything does.
- Whether Foursquare's own data is better than its part in Overture.
- Whether **PAD-US** would close the gap for natural areas. It is in the public domain and the app uses it already, but it was the reference here and could not be tested. Mixed with OpenStreetMap's parks it would have to be published under the ODbL, which is possible.
- A source for trailheads in Minnesota, and whether Wisconsin's Office of Outdoor Recreation would permit the use of its inventory.
- Time and memory of a lookup on a phone.
- The text of Foursquare's notice, which has to go with its records, was not found at the address tried.
