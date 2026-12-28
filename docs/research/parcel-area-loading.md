# Loading the parcels of an area from the three parcel services

Measured on 2026-12-28 for #155, against the Wisconsin statewide parcel layer (ADR-1008), the Metropolitan Council layers (ADR-1019) and the MnGeo compilation (ADR-1133). PAD-US was not queried: the design in #155 asks it at a point. Records were read in memory and discarded: no owner names and no parcel records are stored or recorded here. The design that follows from the figures is proposed in [ADR-1155](../adr/1155-parcels-loaded-as-areas.md).

**Measured** means read from the answers of a service. **Calculated** means worked out from those figures and a stated assumption.

## Result

The gate of #155 is met for all three sources, on the places measured, **on two conditions**:

1. Area queries get a response limit of their own. The 512 KiB of `packages/core/src/land/arcgis.ts` is too small: 20 of the 74 responses of the box sizes measured were larger.
2. Area queries are paged. A response holds at most 2,000 records.

Without the first, a box of 1 km fails in the densest places measured, and in Wisconsin, calculated from the sizes of ADR-1078, any box that touches one of the longest road or river parcels fails at every size.

| Source | Box of 1 km, measured | Verdict |
|---|---|---|
| Wisconsin | 5 to 3,319 parcels, 1 or 2 requests, 5 to 1,490 kB | Met with both conditions |
| Met Council | 4 to 2,980 parcels, 1 or 2 requests (one per county layer or page), 13 to 1,152 kB | Met with both conditions; that paging leaves no parcel out was not checked parcel by parcel here |
| MnGeo statewide | 8 to 834 parcels, 1 request, 5 to 324 kB | Met; the conditions were needed only for larger boxes here, and denser places were not measured |

No published limit on the number of requests was found for any of the three, which is not a permission (see "Terms and limits").

## Method

`scripts/research/parcel-area-loading.mjs` asks each service for the parcels that intersect a square box around a public place, with the fields and the outline parameters of the app (`outSR=4326`, `geometryPrecision=6`, `maxAllowableOffset=0.00001`), one request at a time with 3 s between requests and no retry. It ran on Node from one computer; no phone and no mobile network was involved. It is research, not a test: tests replay recordings and never call live services. To repeat it:

```
node scripts/research/parcel-area-loading.mjs wi|mn-metro|mn-statewide [mode [place]]
```

Requests made, layer descriptions and item descriptions included: Wisconsin 34, Met Council 57, MnGeo 47. Nothing was throttled. One query for the longest parcels of the Wisconsin layer, ordered by `Shape__Length`, was answered with an error; it was not repeated.

Places: Milwaukee City Hall, the State Capitol in Madison, the civic centre of Wauwatosa, Mud Lake in Columbia County and Devil's Lake State Park; Minneapolis City Hall, the civic centre of Woodbury, Lake Rebecca Park Reserve, Lake Harriet and Harriet Island; Duluth City Hall, Canal Park in Duluth, the Olmsted Government Center in Rochester, Quarry Hill Park and Whitewater State Park.

## Terms and limits

Read on 2026-12-28.

- **Wisconsin.** The item description of the service says the data is "free for public consumption". The [State Cartographer's page](https://www.sco.wisc.edu/parcels/data/) disclaims warranty and states no limit on requests. The service sends a header `x-esri-org-request-units-per-min` with a maximum of 6,000. It counts for the whole publishing organisation, so every user of its services shares it, this app included. What one query costs in units could not be told apart from the use by others.
- **Met Council.** The item description says the data is public domain. No terms of use or request limit of the server were found; the page of the Minnesota Geospatial Commons about itself redirected and was not followed.
- **MnGeo.** [MnGeo's disclaimer](https://mn.gov/mngeo/gis-data-and-maps/disclaimer.jsp), which ADR-1133 records as not read, could be fetched: it disclaims warranty, allows any use, and states no limit on requests.
- **All three** answer at most 2,000 records per request (`maxRecordCount`, measured from the layer descriptions) and support `resultOffset` paging.

## Figures

Measured, except that the figures of several requests are added up. "kB" is 1,000 bytes.

| Source | Place | Kind of land | Box side | Parcels | Requests | JSON, kB | Sent compressed, kB | Time, s |
|---|---|---|---:|---:|---:|---:|---:|---:|
| Wisconsin | Milwaukee City Hall | dense city | 500 m | 185 | 1 | 69 | 8.0 | 0.4 |
| Wisconsin | State Capitol, Madison | city centre between lakes | 500 m | 670 | 1 | 252 | 17 | 0.9 |
| Wisconsin | Wauwatosa, civic centre | suburb | 500 m | 139 | 1 | 59 | 8.6 | 0.6 |
| Wisconsin | Mud Lake, Columbia County | rural | 500 m | 9 | 1 | 5 | 0.9 | 0.4 |
| Wisconsin | Devil's Lake State Park | lake and park | 500 m | 4 | 1 | 4 | 1.1 | 5.1 |
| Wisconsin | Milwaukee City Hall | dense city | 1 km | 894 | 1 | 355 | 31 | 0.5 |
| Wisconsin | State Capitol, Madison | city centre between lakes | 1 km | 3319 | 2 | 1490 | 91 | 1.4 |
| Wisconsin | Wauwatosa, civic centre | suburb | 1 km | 519 | 1 | 195 | 26 | 0.8 |
| Wisconsin | Mud Lake, Columbia County | rural | 1 km | 10 | 1 | 5 | 0.9 | 0.3 |
| Wisconsin | Devil's Lake State Park | lake and park | 1 km | 5 | 1 | 5 | 1.3 | 0.3 |
| Wisconsin | Milwaukee City Hall | dense city | 2 km | 2993 | 2 | 1185 | 102 | 2.2 |
| Wisconsin | State Capitol, Madison | city centre between lakes | 2 km | 5556 | 3 | 2336 | 170 | 1.5 |
| Wisconsin | Wauwatosa, civic centre | suburb | 2 km | 2916 | 2 | 1063 | 135 | 0.9 |
| Wisconsin | Mud Lake, Columbia County | rural | 2 km | 45 | 1 | 18 | 2.3 | 0.3 |
| Wisconsin | Devil's Lake State Park | lake and park | 2 km | 45 | 1 | 24 | 4.3 | 0.3 |
| Wisconsin | Mud Lake, Columbia County | rural | 4 km | 164 | 1 | 64 | 7.8 | 0.2 |
| Wisconsin | Devil's Lake State Park | lake and park | 4 km | 208 | 1 | 90 | 14 | 0.3 |
| Met Council | Minneapolis City Hall | dense city | 500 m | 91 | 1 | 33 | 4.1 | 0.5 |
| Met Council | Woodbury, civic centre | suburb | 500 m | 51 | 2 | 21 | 3.7 | 0.4 |
| Met Council | Lake Rebecca Park Reserve | rural | 500 m | 1 | 1 | 11 | 3.1 | 0.1 |
| Met Council | Lake Harriet | lake in a city | 500 m | 0 | 2 | 0 | 0.3 | 0.2 |
| Met Council | Harriet Island | river | 500 m | 32 | 1 | 28 | 6.5 | 0.1 |
| Met Council | Minneapolis City Hall | dense city | 1 km | 2980 | 2 | 1152 | 75 | 0.5 |
| Met Council | Woodbury, civic centre | suburb | 1 km | 367 | 2 | 139 | 21 | 0.2 |
| Met Council | Lake Rebecca Park Reserve | rural | 1 km | 4 | 1 | 13 | 3.6 | 0.1 |
| Met Council | Lake Harriet | lake in a city | 1 km | 60 | 2 | 26 | 3.5 | 0.2 |
| Met Council | Harriet Island | river | 1 km | 839 | 2 | 388 | 44 | 0.5 |
| Met Council | Minneapolis City Hall | dense city | 2 km | 9208 | 5 | 4147 | 258 | 1.6 |
| Met Council | Woodbury, civic centre | suburb | 2 km | 1720 | 2 | 638 | 87 | 0.4 |
| Met Council | Lake Rebecca Park Reserve | rural | 2 km | 17 | 1 | 23 | 5.8 | 0.1 |
| Met Council | Lake Harriet | lake in a city | 2 km | 2371 | 3 | 809 | 108 | 0.5 |
| Met Council | Harriet Island | river | 2 km | 2743 | 3 | 1207 | 161 | 0.7 |
| Met Council | Lake Rebecca Park Reserve | rural | 4 km | 76 | 1 | 52 | 11 | 0.1 |
| MnGeo statewide | Duluth City Hall | dense city | 500 m | 184 | 1 | 72 | 9.8 | 0.5 |
| MnGeo statewide | Olmsted Government Center, Rochester | town centre | 500 m | 115 | 1 | 45 | 5.9 | 0.1 |
| MnGeo statewide | Quarry Hill Park, Rochester | suburb | 500 m | 7 | 1 | 4 | 1.0 | 0.3 |
| MnGeo statewide | Whitewater State Park | rural | 500 m | 2 | 1 | 2 | 0.6 | 0.1 |
| MnGeo statewide | Canal Park, Duluth | lake shore | 500 m | 106 | 1 | 40 | 5.2 | 0.1 |
| MnGeo statewide | Duluth City Hall | dense city | 1 km | 834 | 1 | 324 | 48 | 0.7 |
| MnGeo statewide | Olmsted Government Center, Rochester | town centre | 1 km | 522 | 1 | 200 | 30 | 0.5 |
| MnGeo statewide | Quarry Hill Park, Rochester | suburb | 1 km | 85 | 1 | 34 | 5.7 | 0.4 |
| MnGeo statewide | Whitewater State Park | rural | 1 km | 8 | 1 | 5 | 1.1 | 0.1 |
| MnGeo statewide | Canal Park, Duluth | lake shore | 1 km | 342 | 1 | 144 | 20 | 0.6 |
| MnGeo statewide | Duluth City Hall | dense city | 2 km | 2685 | 2 | 1029 | 165 | 2.1 |
| MnGeo statewide | Olmsted Government Center, Rochester | town centre | 2 km | 2383 | 2 | 873 | 137 | 1.7 |
| MnGeo statewide | Quarry Hill Park, Rochester | suburb | 2 km | 1350 | 1 | 516 | 88 | 0.7 |
| MnGeo statewide | Whitewater State Park | rural | 2 km | 28 | 1 | 16 | 2.9 | 0.1 |
| MnGeo statewide | Canal Park, Duluth | lake shore | 2 km | 1017 | 1 | 404 | 63 | 0.5 |
| MnGeo statewide | Whitewater State Park | rural | 4 km | 109 | 1 | 55 | 9.1 | 0.2 |
| MnGeo statewide | Canal Park, Duluth | lake shore | 4 km | 4624 | 3 | 1766 | 292 | 1.4 |

- **Time.** Over the 74 requests of the table: median 0.31 s, nine in ten within 0.73 s, the slowest 5.1 s (the first request at Devil's Lake). Reading the JSON and building the outlines took at most 71 ms on that computer.
- **Per parcel**, over responses of more than 200 records: about 405 bytes of JSON, 43 bytes compressed.
- **Outlines.** No record came without one. A parcel that touches the box comes with its whole outline, however far it reaches: up to 9.6 km across in Rochester.
- **Large parcels.** The largest single record met was 11 kB (a river parcel at Harriet Island). The longest road and river parcels were measured for ADR-1078: up to 1.5 MB each in Wisconsin and 53 kB in the Minnesota metro, generalised as here. One such record is larger than 512 KiB, and paging cannot split it. The largest parcel of the statewide compilation is not known.

## Coarser outlines

A box of 1 km, with `maxAllowableOffset` 0.00005 and 0.0001 (about 5 and 10 m) instead of 0.00001. The deviation is the distance from corners of the first outline to the coarser one.

| Place | JSON saved, 5 m | JSON saved, 10 m | Largest deviation, 5 m | Largest deviation, 10 m |
|---|---:|---:|---:|---:|
| Milwaukee City Hall | 4% | 7% | 5.5 m | 10.1 m |
| Devil's Lake State Park | 19% | 25% | 4.5 m | 10.1 m |
| Minneapolis City Hall | 6% | 11% | 5.3 m | 10.7 m |
| Harriet Island | 11% | 15% | 5.5 m | 10.9 m |
| Duluth City Hall | 5% | 9% | 5.6 m | 10.9 m |
| Canal Park | 10% | 12% | 5.6 m | 11.0 m |

Most of an answer is attributes, so coarser outlines save little and cost up to the 10 m that the app claims as its best (ADR-1078). For the longest parcels the saving is large: ADR-1078 records 5.9 MB falling to 1.5 MB at 0.00001.

## Paging

A page can be short without a parcel being lost, and this matters for the code that follows.

- A page that was cut off (`exceededTransferLimit`) can hold fewer than 2,000 records: 1,930 to 1,999.
- The count and the list of ids for the same box were higher than the number of different parcels in the pages: 9,209 and 9,202 (Minneapolis), 2,391 and 2,301 (Lake Harriet), 2,688 and 2,649 (Duluth), all boxes of 2 km. 5,556 and 5,556 in Madison, where no page was short.
- In Duluth, the 39 ids that the pages lacked were asked for by id: all 39 parcels lie **outside** the box. So the list of ids is coarser than the query for records. The same was not checked for the other two places.
- Sorting by `OBJECTID`, leaving out the geometry and not generalising it changed nothing.
- The next page starts at the number of records already received. After a short page it repeats some (36 in Duluth), which are dropped by their id. Each layer numbers its own.

So a load is taken as complete when a page is not cut off. A count is no test of it: it can include parcels outside the box.

## How often, and what an hour costs

Calculated. Assumptions: a box of 1 km whose centre is snapped to a grid of 250 m, the next box loaded when the walker is within 200 m of an edge, a straight walk at 5 km/h.

- At a load the walker is at least 375 m from every edge. The next load comes after at least 175 m, typically 300 m.
- **Loads an hour:** about 17, at most 29.
- **Requests an hour:** 17 in most places; 34 where every load needs a second page or layer; at most about 60.
- **The margin of 200 m** is 144 s of walking: time for a slow answer or a retry before the loaded area ends.

An hour with every load like the one at that kind of place, about 17 loads:

| Land | Box of 1 km, measured | Sent compressed an hour | JSON read an hour |
|---|---|---:|---:|
| Rural, park | 5 to 13 kB, 1 to 4 kB compressed | 0.02 to 0.06 MB | 0.1 to 0.2 MB |
| Suburb | 34 to 195 kB, 6 to 26 kB | 0.1 to 0.4 MB | 0.6 to 3.3 MB |
| Town and city | 144 to 1,490 kB, 20 to 91 kB | 0.3 to 1.6 MB | 2.4 to 25 MB |

**Storage.** Only the current box needs to be held, in memory: up to 1.5 MB of JSON in the measured places. Nothing is written to the device. The memory the outlines take once read was not measured.

Other sizes, for the densest places measured:

| Box side | Parcels | Requests a load | JSON a load | Loads an hour (margin, grid) |
|---|---:|---:|---:|---|
| 500 m | up to 670 | 1 (2 at a county layer border) | up to 252 kB | about 33 (100 m, 100 m) |
| 1 km | up to 3,319 | 1 or 2 | up to 1.5 MB | about 17 (200 m, 250 m) |
| 2 km | up to 9,208 | up to 5 | up to 4.1 MB | about 7 (250 m, 500 m) |

A box of 4 km was measured only in open land and at the lake shore in Duluth, where it already held 4,624 parcels (3 requests, 1.8 MB).

## Privacy

Calculated. With a grid of 250 m, the box of a request says that the sender was in a square of about 250 m at its middle when it was sent. The series of boxes shows the way to about that precision. A coarser grid says less and costs loads: with 500 m the next load can come after 50 m.

## What remains unknown

- Times, reading cost and battery use on a phone and over a mobile network.
- Places denser than those measured, and the other counties of the statewide compilation.
- The longest parcels of the statewide compilation, and today's figures for those of the other two.
- What the services do under the load of many users, and what one query costs in Wisconsin's shared units.
- Only Duluth was checked parcel by parcel for records left out of pages.
