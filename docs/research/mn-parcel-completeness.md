# Owner fields of the Minnesota statewide parcel compilation

Measured on 2026-12-27 for #143, against `plan_parcels_open/FeatureServer` of MnGeo (ADR-1133): layer 0 (parcels) and layer 1 (one row per county). Aggregate counts only: no owner names and no parcel records were downloaded or are recorded here. The result dates quickly, since MnGeo reloads the counties every quarter.

## Method

`scripts/research/mn-parcel-completeness.mjs` sends ArcGIS statistics queries (`outStatistics` with `groupByFieldsForStatistics` on `co_code`) to layer 0, with where clauses for an empty `owner_name`, an empty `tax_name`, a filled `owner_more`, an `owner_name` that reads "Unknown", "Unknown Owner" or "Owner Unknown", and one that joins lines with " | ". It reads `countyfips`, `countyname`, `acqdate` and `gac_open_approval` of layer 1, and the extent of each enabled county's parcels (`returnExtentOnly`, in WGS 84). It pauses 1.5 s between requests and retries failed ones. It is research, not a test: tests replay recordings and never call live services. To repeat it:

```
MKFA_DEV_NET=1 scripts/dev.sh node scripts/research/mn-parcel-completeness.mjs
```

## Rule

A county is enabled when it is in layer 0, is not one of the seven metro counties of the Metropolitan Council's service (Anoka, Carver, Dakota, Hennepin, Ramsey, Scott, Washington: ADR-1019 and #137), and its `owner_name` is empty on at most 10% of its parcels. The counties fall into two groups with nothing between them: at most 7.2% empty (Pennington) or at least 90.5% (Marshall).

## Findings

- **60 counties are in layer 0, Dodge included** (12,364 parcels); the metadata's list of 59 lacks it. 2,714,537 parcels in all.
- **Layer 1 has all 87 counties.** `gac_open_approval` is `true` for the 60 in layer 0 and `false` for the other 27. `acqdate` is filled for the 60, between 2025-10-22 (Red Lake) and 2026-11-09 (Chisago, Clay, Rice); `rundate` is 2026-11-09 for all but Rice.
- **`exp_date` is empty in 49 of the 60 counties.** It is filled in the seven metro counties and in Cook, Lake, St. Louis and Wabasha. So the date of an answer is the county's `acqdate` (ADR-1133, open question 7).
- **22 counties leave `owner_name` empty** on 90% or more of their parcels; 12 of them on all. Several fill `tax_name` instead (Benton, Big Stone, Clay, Clearwater, Itasca, McLeod, Pope and others). The taxpayer is not the owner, so those counties are not enabled.
- **31 counties are enabled**, below.
- `owner_more` is filled in eight counties only. In Jackson it holds "Attn:" and "C/O" lines; in Dodge, Pennington, Wabasha and Winona also addresses, notes and a few words such as "Life Estate" or "Public Hunting Grounds" besides second owners.
- **No marker for a withheld name** was found. Some counties write "Unknown" (St. Louis 279 parcels, Cook 4, Murray 2, Polk 2, Dodge 2, Chippewa 1, Wright 1); the adapter treats it as no value.
- Wabasha joins owner lines in `owner_name` with " | " (3,890 parcels); 578 of the later lines start with "%" for "care of", 150 with "C/O" and 9 with "Attn".
- `ctu_name` (city or township) is empty for every parcel in 15 of the 31 enabled counties, Olmsted and St. Louis among them; `postcomm` (postal community) fills some of the gap, for example in 85% of Olmsted's parcels, but none in St. Louis.

## Enabled counties

Aitkin, Becker, Carlton, Cass, Chippewa, Chisago, Cook, Crow Wing, Dodge, Douglas, Isanti, Jackson, Koochiching, Lac qui Parle, Lake, Lyon, Morrison, Mower, Murray, Olmsted, Otter Tail, Pennington, Pipestone, Polk, Sherburne, Steele, Stevens, St. Louis, Wabasha, Winona, Wright.

Not enabled for empty owner fields: Benton, Big Stone, Clay, Clearwater, Fillmore, Grant, Houston, Itasca, Lake of the Woods, Marshall, McLeod, Mille Lacs, Norman, Pope, Red Lake, Renville, Rice, Stearns, Traverse, Waseca, Wilkin, Yellow Medicine.

## Per county

| County | Code | Parcels | Empty owner_name | Share | Empty tax_name | owner_more | "Unknown" | Joined by " \| " | exp_date | Acquired | Enabled |
|---|---|---:|---:|---:|---:|---:|---:|---:|---|---|---|
| Aitkin | 27001 | 43015 | 15 | 0.0% | 15 | 0 | 0 | 0 | empty | 2026-08-11 | yes |
| Anoka | 27003 | 140221 | 1164 | 0.8% | 1164 | 0 | 0 | 0 | 2026-07-08 | 2026-11-02 | metro |
| Becker | 27005 | 35759 | 1876 | 5.2% | 35759 | 0 | 0 | 0 | empty | 2026-10-21 | yes |
| Benton | 27009 | 20313 | 20313 | 100.0% | 332 | 0 | 0 | 0 | empty | 2026-09-15 | no |
| Big Stone | 27011 | 7899 | 7899 | 100.0% | 547 | 0 | 0 | 0 | empty | 2026-07-30 | no |
| Carlton | 27017 | 34068 | 1068 | 3.1% | 1186 | 0 | 0 | 0 | empty | 2026-07-16 | yes |
| Carver | 27019 | 47886 | 47886 | 100.0% | 301 | 0 | 0 | 0 | 2026-06-27 | 2026-11-02 | metro |
| Cass | 27021 | 51689 | 2263 | 4.4% | 51689 | 0 | 0 | 0 | empty | 2026-09-15 | yes |
| Chippewa | 27023 | 11964 | 674 | 5.6% | 11964 | 0 | 1 | 0 | empty | 2026-08-18 | yes |
| Chisago | 27025 | 30069 | 236 | 0.8% | 30069 | 0 | 0 | 0 | empty | 2026-11-09 | yes |
| Clay | 27027 | 31478 | 31478 | 100.0% | 1094 | 0 | 0 | 0 | empty | 2026-11-09 | no |
| Clearwater | 27029 | 9791 | 9791 | 100.0% | 247 | 0 | 0 | 0 | empty | 2026-08-31 | no |
| Cook | 27031 | 12699 | 508 | 4.0% | 508 | 0 | 4 | 0 | 2026-10-05 | 2026-10-09 | yes |
| Crow Wing | 27035 | 75417 | 650 | 0.9% | 650 | 0 | 0 | 0 | empty | 2026-10-15 | yes |
| Dakota | 27037 | 154315 | 5738 | 3.7% | 5738 | 43834 | 0 | 0 | 2026-07-06 | 2026-11-02 | metro |
| Dodge | 27039 | 12364 | 63 | 0.5% | 12364 | 7085 | 2 | 0 | empty | 2026-07-22 | yes |
| Douglas | 27041 | 33643 | 2291 | 6.8% | 2292 | 0 | 0 | 0 | empty | 2026-09-15 | yes |
| Fillmore | 27045 | 20917 | 20917 | 100.0% | 20917 | 0 | 0 | 0 | empty | 2026-07-09 | no |
| Grant | 27051 | 7723 | 7546 | 97.7% | 604 | 0 | 0 | 0 | empty | 2026-08-11 | no |
| Hennepin | 27053 | 447044 | 0 | 0.0% | 0 | 0 | 0 | 0 | 2026-07-13 | 2026-11-02 | metro |
| Houston | 27055 | 16748 | 16748 | 100.0% | 16748 | 0 | 0 | 0 | empty | 2026-10-28 | no |
| Isanti | 27059 | 23889 | 64 | 0.3% | 23889 | 0 | 0 | 0 | empty | 2026-09-15 | yes |
| Itasca | 27061 | 80693 | 80693 | 100.0% | 2834 | 0 | 0 | 0 | empty | 2026-09-28 | no |
| Jackson | 27063 | 11035 | 192 | 1.7% | 11035 | 2379 | 0 | 0 | empty | 2026-07-09 | yes |
| Koochiching | 27071 | 55291 | 480 | 0.9% | 55291 | 0 | 0 | 0 | empty | 2026-11-04 | yes |
| Lac qui Parle | 27073 | 8876 | 248 | 2.8% | 248 | 0 | 0 | 0 | empty | 2025-12-10 | yes |
| Lake | 27075 | 47147 | 161 | 0.3% | 161 | 0 | 0 | 0 | 2026-10-12 | 2026-10-16 | yes |
| Lake of the Woods | 27077 | 9011 | 8649 | 96.0% | 69 | 0 | 0 | 0 | empty | 2026-10-12 | no |
| Lyon | 27083 | 16403 | 54 | 0.3% | 54 | 0 | 0 | 0 | empty | 2026-09-16 | yes |
| Marshall | 27089 | 15484 | 14019 | 90.5% | 782 | 0 | 0 | 0 | empty | 2026-08-31 | no |
| McLeod | 27085 | 20477 | 20477 | 100.0% | 25 | 0 | 0 | 0 | empty | 2026-09-15 | no |
| Mille Lacs | 27095 | 20951 | 20406 | 97.4% | 868 | 0 | 0 | 0 | empty | 2026-08-20 | no |
| Morrison | 27097 | 30113 | 385 | 1.3% | 30113 | 0 | 0 | 0 | empty | 2026-11-02 | yes |
| Mower | 27099 | 22956 | 86 | 0.4% | 22956 | 0 | 0 | 0 | empty | 2026-08-06 | yes |
| Murray | 27101 | 10214 | 2 | 0.0% | 10214 | 0 | 2 | 0 | empty | 2026-10-20 | yes |
| Norman | 27107 | 9705 | 9705 | 100.0% | 9705 | 0 | 0 | 0 | empty | 2026-06-16 | no |
| Olmsted | 27109 | 67064 | 130 | 0.2% | 67064 | 35000 | 0 | 0 | empty | 2026-10-27 | yes |
| Otter Tail | 27111 | 67309 | 2665 | 4.0% | 2631 | 0 | 0 | 0 | empty | 2026-11-04 | yes |
| Pennington | 27113 | 10487 | 756 | 7.2% | 756 | 4648 | 0 | 0 | empty | 2026-10-13 | yes |
| Pipestone | 27117 | 8359 | 32 | 0.4% | 32 | 0 | 0 | 0 | empty | 2026-08-06 | yes |
| Polk | 27119 | 28901 | 351 | 1.2% | 351 | 0 | 2 | 0 | empty | 2026-09-01 | yes |
| Pope | 27121 | 14032 | 13365 | 95.2% | 1122 | 0 | 0 | 0 | empty | 2026-11-02 | no |
| Ramsey | 27123 | 172178 | 4608 | 2.7% | 4608 | 74011 | 0 | 0 | 2026-07-01 | 2026-11-02 | metro |
| Red Lake | 27125 | 4200 | 3933 | 93.6% | 327 | 0 | 0 | 0 | empty | 2025-10-22 | no |
| Renville | 27129 | 16175 | 15133 | 93.6% | 897 | 0 | 0 | 0 | empty | 2026-11-02 | no |
| Rice | 27131 | 28265 | 28265 | 100.0% | 28265 | 0 | 0 | 0 | empty | 2026-11-09 | no |
| Scott | 27139 | 61696 | 61696 | 100.0% | 0 | 0 | 0 | 0 | 2026-07-01 | 2026-11-02 | metro |
| Sherburne | 27141 | 44761 | 1916 | 4.3% | 1916 | 0 | 0 | 0 | empty | 2026-09-08 | yes |
| Stearns | 27145 | 73242 | 73242 | 100.0% | 73242 | 0 | 0 | 0 | empty | 2026-10-15 | no |
| Steele | 27147 | 20217 | 179 | 0.9% | 20217 | 0 | 0 | 0 | empty | 2026-11-02 | yes |
| Stevens | 27149 | 8158 | 0 | 0.0% | 8158 | 0 | 0 | 0 | empty | 2026-08-12 | yes |
| St. Louis | 27137 | 186323 | 1023 | 0.5% | 1023 | 0 | 279 | 0 | 2026-10-30 | 2026-11-04 | yes |
| Traverse | 27155 | 6248 | 5989 | 95.9% | 274 | 0 | 0 | 0 | empty | 2026-11-04 | no |
| Wabasha | 27157 | 17323 | 499 | 2.9% | 499 | 777 | 0 | 3890 | 2026-01-30 | 2026-11-04 | yes |
| Waseca | 27161 | 12345 | 12345 | 100.0% | 12345 | 0 | 0 | 0 | empty | 2026-09-17 | no |
| Washington | 27163 | 119096 | 19 | 0.0% | 19 | 0 | 0 | 0 | 2026-06-29 | 2026-11-02 | metro |
| Wilkin | 27167 | 8571 | 7836 | 91.4% | 375 | 0 | 0 | 0 | empty | 2026-08-11 | no |
| Winona | 27169 | 25552 | 755 | 3.0% | 25552 | 12566 | 0 | 0 | empty | 2026-09-17 | yes |
| Wright | 27171 | 75988 | 2223 | 2.9% | 2223 | 0 | 1 | 0 | empty | 2026-09-22 | yes |
| Yellow Medicine | 27173 | 10780 | 9934 | 92.2% | 441 | 0 | 0 | 0 | empty | 2026-11-03 | no |

Not in layer 0 (open approval): Beltrami (false), Blue Earth (false), Brown (false), Cottonwood (false), Faribault (false), Freeborn (false), Goodhue (false), Hubbard (false), Kanabec (false), Kandiyohi (false), Kittson (false), Le Sueur (false), Lincoln (false), Mahnomen (false), Martin (false), Meeker (false), Nicollet (false), Nobles (false), Pine (false), Redwood (false), Rock (false), Roseau (false), Sibley (false), Swift (false), Todd (false), Wadena (false), Watonwan (false)

## Extent of the enabled counties' parcels

WGS 84, degrees. The adapter asks the service only within these boxes plus 0.01 degrees, and then keeps the parcels of enabled counties by `co_code`.

| Code | South | North | West | East |
|---|---:|---:|---:|---:|
| 27001 | 46.1540 | 47.0302 | -93.8122 | -93.0537 |
| 27005 | 46.7155 | 47.1526 | -96.1947 | -95.1622 |
| 27017 | 46.4172 | 46.7691 | -93.0647 | -92.2917 |
| 27021 | 46.2765 | 47.4808 | -94.7871 | -93.7740 |
| 27023 | 44.7510 | 45.1527 | -96.0370 | -95.2465 |
| 27025 | 45.2962 | 45.7309 | -93.1421 | -92.6476 |
| 27031 | 47.4652 | 48.2459 | -91.0320 | -89.4917 |
| 27035 | 46.1560 | 46.8054 | -94.3952 | -93.7760 |
| 27039 | 43.8484 | 44.1969 | -93.0460 | -92.6782 |
| 27041 | 45.7586 | 46.1082 | -95.7701 | -95.1386 |
| 27059 | 45.4117 | 45.7342 | -93.5135 | -93.0196 |
| 27063 | 43.5000 | 43.8481 | -95.4547 | -94.8544 |
| 27071 | 47.8458 | 48.7110 | -94.4304 | -93.0807 |
| 27073 | 44.8047 | 45.2750 | -96.4529 | -95.7366 |
| 27075 | 46.9400 | 48.2043 | -91.8001 | -91.0208 |
| 27083 | 44.1951 | 44.6308 | -96.0935 | -95.5933 |
| 27097 | 45.7739 | 46.3482 | -94.6534 | -93.7635 |
| 27099 | 43.4997 | 43.8488 | -93.0496 | -92.4490 |
| 27101 | 43.8479 | 44.1965 | -96.0646 | -95.4621 |
| 27109 | 43.8339 | 44.1956 | -92.6893 | -92.0789 |
| 27111 | 46.1068 | 46.7181 | -96.2812 | -95.1457 |
| 27113 | 47.9338 | 48.1750 | -96.5012 | -95.5823 |
| 27117 | 43.8486 | 44.1975 | -96.4534 | -96.0637 |
| 27119 | 47.4985 | 48.1740 | -97.1472 | -95.5536 |
| 27141 | 45.2468 | 45.5602 | -94.1536 | -93.5098 |
| 27147 | 43.8481 | 44.1967 | -93.4068 | -93.0454 |
| 27149 | 45.4120 | 45.7600 | -96.2541 | -95.7474 |
| 27137 | 46.6501 | 48.6282 | -93.0980 | -91.7889 |
| 27157 | 44.1067 | 44.4554 | -92.5510 | -91.8584 |
| 27169 | 43.8463 | 44.1931 | -92.0795 | -91.2852 |
| 27171 | 44.9777 | 45.4237 | -94.2615 | -93.5152 |
