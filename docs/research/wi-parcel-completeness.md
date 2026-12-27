# Completeness of the Wisconsin statewide parcel layer

Measured on 2026-12-27 for #132, against `Wisconsin_Statewide_Parcels_DB/FeatureServer/0` (ADR-1008). Aggregate counts only: no owner names and no parcel records were downloaded or are recorded here. The result dates quickly, since the state reloads counties.

## Method

`scripts/research/wi-parcel-completeness.mjs` sends ArcGIS statistics queries (`returnCountOnly`, and `outStatistics` with `groupByFieldsForStatistics`) on `CONAME`, with the where clauses `OWNERNME1 = 'NOT AVAILABLE'` and `OWNERNME1 IS NULL OR OWNERNME1 = ''`. It pauses 1.5 s between requests and retries failed ones. It is research, not a test: tests replay recordings and never call live services. To repeat it:

```
MKFA_DEV_NET=1 scripts/dev.sh node scripts/research/wi-parcel-completeness.mjs
```

`OWNERNME2` and the mailing-address fields were not measured.

## Layer metadata

- Name: `V1200_WisconsinParcels_20261201`
- Last edit of the data (`editingInfo`): 2026-12-23 21:27 UTC
- Parcels: 3,574,646; `maxRecordCount` 2000
- `NOT AVAILABLE` in `OWNERNME1`: 90,652 (2.5%); empty or null: 59,681 (1.7%)
- `LOADDATE` is the county's load, between 2026-01-16 (Portage) and 2026-04-20 (Price, Trempealeau); a county has one date, except Calumet (3 dates) and Winnebago (2).

## Findings

- **All 72 counties are present**, each with thousands of parcels; the smallest is Menominee (4,514), then Pepin and Florence.
- The layer has a 73rd group, `MENOMONIE`, with one parcel loaded 2026-06-25 and an empty owner. It is a city in Dunn County, not a county; it looks like a mislabelled record. No county has zero parcels.
- **Withheld names are concentrated in two counties.** Kenosha withholds 64,144 of 68,499 parcels (93.6% `NOT AVAILABLE`, 94.9% with blanks). Dane withholds 25,034 of 218,857 (11.4%). Together they hold 89,178 of the 90,652 redacted names (98.4%).
- Every other county has under 300 `NOT AVAILABLE` parcels (Barron 263, Vilas 256, Columbia 202, Brown 196, Manitowoc 152, Sheboygan 136).
- Blank owners are spread over many counties: Outagamie 6,522 (6.9%), Walworth 3,555, Vilas 3,169, Polk 3,132, Washburn 3,050 (8.7%), Chippewa 2,746, Barron 2,607, Menominee 7.8%. Dunn, Jefferson, La Crosse, Wood, Forest, Green Lake, Oneida and Ozaukee have none or almost none.
- In the app, `NOT AVAILABLE` and blank were both absent (ADR-1008), so a parcel there answered with no owner, which reads as "unknown" (ADR-0002). Since ADR-1135 a `NOT AVAILABLE` name is withheld, and the app says that the county does not publish it; blank stays unknown.

## Per county

| County | Parcels | NOT AVAILABLE | Blank | Withheld share | LOADDATE (parcels) |
|---|---:|---:|---:|---:|---|
| ADAMS | 38489 | 0 | 233 | 0.6% | 3/04/2026 (38489) |
| ASHLAND | 21352 | 0 | 24 | 0.1% | 3/12/2026 (21352) |
| BARRON | 45011 | 263 | 2607 | 6.4% | 1/28/2026 (45011) |
| BAYFIELD | 35897 | 0 | 856 | 2.4% | 3/12/2026 (35897) |
| BROWN | 105679 | 196 | 365 | 0.5% | 2/05/2026 (105679) |
| BUFFALO | 24414 | 0 | 160 | 0.7% | 3/13/2026 (24414) |
| BURNETT | 34015 | 0 | 1153 | 3.4% | 2/10/2026 (34015) |
| CALUMET | 29685 | 8 | 792 | 2.7% | 3/03/2026 (3839), 3/11/2026 (24427), 3/13/2026 (1419) |
| CHIPPEWA | 52868 | 0 | 2746 | 5.2% | 2/10/2026 (52868) |
| CLARK | 35567 | 5 | 15 | 0.1% | 2/17/2026 (35567) |
| COLUMBIA | 43719 | 202 | 159 | 0.8% | 3/03/2026 (43719) |
| CRAWFORD | 23135 | 25 | 67 | 0.4% | 3/23/2026 (23135) |
| DANE | 218857 | 25034 | 1 | 11.4% | 3/09/2026 (218857) |
| DODGE | 47987 | 16 | 16 | 0.1% | 3/10/2026 (47987) |
| DOOR | 43560 | 16 | 1765 | 4.1% | 3/10/2026 (43560) |
| DOUGLAS | 47729 | 1 | 13 | 0.0% | 3/10/2026 (47729) |
| DUNN | 36011 | 0 | 0 | 0.0% | 3/13/2026 (36011) |
| EAU CLAIRE | 52015 | 1 | 229 | 0.4% | 3/03/2026 (52015) |
| FLORENCE | 12168 | 7 | 275 | 2.3% | 2/28/2026 (12168) |
| FOND DU LAC | 60408 | 1 | 2048 | 3.4% | 2/11/2026 (60408) |
| FOREST | 21022 | 1 | 0 | 0.0% | 2/04/2026 (21022) |
| GRANT | 48765 | 9 | 149 | 0.3% | 3/12/2026 (48765) |
| GREEN | 28052 | 0 | 577 | 2.1% | 3/13/2026 (28052) |
| GREEN LAKE | 19471 | 6 | 0 | 0.0% | 3/04/2026 (19471) |
| IOWA | 31740 | 0 | 928 | 2.9% | 3/11/2026 (31740) |
| IRON | 17963 | 0 | 786 | 4.4% | 3/2/2026 (17963) |
| JACKSON | 27652 | 11 | 856 | 3.1% | 3/12/2026 (27652) |
| JEFFERSON | 45169 | 0 | 0 | 0.0% | 2/09/2026 (45169) |
| JUNEAU | 31381 | 0 | 47 | 0.1% | 1/26/2026 (31381) |
| KENOSHA | 68499 | 64144 | 881 | 94.9% | 3/09/2026 (68499) |
| KEWAUNEE | 16750 | 2 | 121 | 0.7% | 3/02/2026 (16750) |
| LA CROSSE | 54142 | 0 | 0 | 0.0% | 3/03/2026 (54142) |
| LAFAYETTE | 21562 | 0 | 206 | 1.0% | 3/10/2026 (21562) |
| LANGLADE | 29492 | 0 | 54 | 0.2% | 3/09/2026 (29492) |
| LINCOLN | 30616 | 0 | 92 | 0.3% | 2/16/2026 (30616) |
| MANITOWOC | 49744 | 152 | 59 | 0.4% | 1/21/2026 (49744) |
| MARATHON | 83708 | 1 | 584 | 0.7% | 3/04/2026 (83708) |
| MARINETTE | 57986 | 2 | 551 | 1.0% | 3/05/2026 (57986) |
| MARQUETTE | 22030 | 4 | 599 | 2.7% | 3/02/2026 (22030) |
| MENOMINEE | 4514 | 0 | 352 | 7.8% | 3/12/2026 (4514) |
| MENOMONIE | 1 | 0 | 1 | 100.0% | 6/25/2026 (1) |
| MILWAUKEE | 280676 | 0 | 341 | 0.1% | 2/19/2026 (280676) |
| MONROE | 39367 | 0 | 362 | 0.9% | 3/10/2026 (39367) |
| OCONTO | 42142 | 22 | 115 | 0.3% | 3/12/2026 (42142) |
| ONEIDA | 58355 | 52 | 0 | 0.1% | 3/03/2026 (58355) |
| OUTAGAMIE | 94426 | 22 | 6522 | 6.9% | 3/03/2026 (94426) |
| OZAUKEE | 41165 | 6 | 0 | 0.0% | 2/20/2026 (41165) |
| PEPIN | 9693 | 1 | 6 | 0.1% | 2/02/2026 (9693) |
| PIERCE | 28378 | 0 | 1204 | 4.2% | 3/04/2026 (28378) |
| POLK | 48937 | 6 | 3132 | 6.4% | 2/16/2026 (48937) |
| PORTAGE | 47509 | 0 | 2471 | 5.2% | 1/16/2026 (47509) |
| PRICE | 27890 | 0 | 1133 | 4.1% | 4/20/2026 (27890) |
| RACINE | 84569 | 1 | 1898 | 2.2% | 3/12/2026 (84569) |
| RICHLAND | 20907 | 0 | 117 | 0.6% | 3/10/2026 (20907) |
| ROCK | 73143 | 0 | 16 | 0.0% | 3/05/2026 (73143) |
| RUSK | 29163 | 0 | 843 | 2.9% | 3/19/2026 (29163) |
| SAUK | 50762 | 17 | 21 | 0.1% | 2/20/2026 (50762) |
| SAWYER | 42906 | 0 | 1856 | 4.3% | 3/19/2026 (42906) |
| SHAWANO | 40318 | 0 | 12 | 0.0% | 3/03/2026 (40318) |
| SHEBOYGAN | 62042 | 136 | 2482 | 4.2% | 3/03/2026 (62042) |
| ST CROIX | 54900 | 8 | 10 | 0.0% | 3/13/2026 (54900) |
| TAYLOR | 25650 | 1 | 16 | 0.1% | 2/12/2026 (25650) |
| TREMPEALEAU | 33157 | 0 | 1278 | 3.9% | 4/20/2026 (33157) |
| VERNON | 35555 | 0 | 972 | 2.7% | 3/13/2026 (35555) |
| VILAS | 49901 | 256 | 3169 | 6.9% | 2/19/2026 (49901) |
| WALWORTH | 69231 | 1 | 3555 | 5.1% | 3/09/2026 (69231) |
| WASHBURN | 34927 | 3 | 3050 | 8.7% | 1/28/2026 (34927) |
| WASHINGTON | 63682 | 5 | 549 | 0.9% | 3/06/2026 (63682) |
| WAUKESHA | 164715 | 5 | 1905 | 1.2% | 3/10/2026 (164715) |
| WAUPACA | 43171 | 2 | 428 | 1.0% | 3/11/2026 (43171) |
| WAUSHARA | 31328 | 0 | 2 | 0.0% | 3/11/2026 (31328) |
| WINNEBAGO | 80772 | 1 | 1849 | 2.3% | 3/03/2026 (172), 3/13/2026 (80600) |
| WOOD | 46484 | 0 | 0 | 0.0% | 3/6/2026 (46484) |

Share is `NOT AVAILABLE` plus blank, over parcels.

## Proposal (not implemented)

A parcel with no owner in Kenosha County is almost always one that the county withholds, not one the layer lacks; in Dane County about one in nine. Today the app cannot tell these apart from a parcel with no owner on record. It could show a line such as "This county does not publish owner names" when the county of the parcel is on a list kept from this measurement, or when the source marks the name as redacted. The list would need repeating the measurement, and the app already receives `county`. Tracked in a separate issue.
