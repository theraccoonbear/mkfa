# ADR-1036: Sea level from EGM2008 on a 20' grid that ships with the app

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

The recorder stores altitudes above the WGS84 ellipsoid (ADR-1005). People, maps and GPX files use the height above sea level. The difference is the height of the geoid, which gravity models give for every position.

Android converts with [`AltitudeConverter`](https://developer.android.com/reference/android/location/altitude/AltitudeConverter) from API level 34 on, and with `AltitudeConverterCompat` of AndroidX before that. Neither helps on iOS, on the web or on the server, and the same recording should have the same elevation everywhere.

NGA, the US agency that publishes the models, calls EGM84 and EGM96 legacy products and recommends EGM2008 ([WGS 84 page](https://earth-info.nga.mil/index.php?dir=wgs84&action=wgs84)). EGM96 differs from EGM2008 by 0.55 m (RMS) and up to 12.0 m at the test points below.

Grids of EGM2008 in steps of 0.1 m, one character per value:

| Grid | Interpolation | RMS | Above 1 m | Largest | Size | gzip |
|---|---|---|---|---|---|---|
| 60' | bilinear | 0.52 m | 4.9% | 15.2 m | 66 KB | 42 KB |
| 30' | bilinear | 0.22 m | 0.81% | 6.5 m | 260 KB | 130 KB |
| 30' | bicubic | 0.17 m | 0.40% | 4.2 m | 260 KB | 130 KB |
| **20'** | **bilinear** | **0.12 m** | **0.11%** | **3.7 m** | **584 KB** | **246 KB** |
| 20' | bicubic | 0.09 m | 0.02% | 2.3 m | 584 KB | 246 KB |
| 15' | bilinear | 0.08 m | 0.01% | 2.5 m | 1,038 KB | 379 KB |

RMS and shares are over the 500,000 [test points of GeographicLib](https://geographiclib.sourceforge.io/C++/doc/geoid.html#testgeoid), which are spread evenly over the globe and were computed with NGA's own harmonic synthesis program to 1 µm. The largest error is over those and all 9.3 million nodes of GeographicLib's 5' grid. These are errors against the model, not against the real sea level.

## Decision

**Model.** EGM2008 on a 20' grid, interpolated bilinearly. A phone's own altitude is off by several metres, so the largest error, 3.7 m in the Sierra Nevada de Santa Marta in Colombia, is no worse than that, and nearly everywhere the error does not matter. The 30' grid is off by more than 4 m on Tenerife and Hawaii too. Bicubic interpolation would gain little that shows, for the extra handling of the poles.

**Data.** `packages/core/tools/geoid.ts` makes `src/geoid-grid.ts` from GeographicLib's `egm2008-5.zip`, pinned by SHA-256, and prints the errors at all test points. The result is committed. It is a TypeScript module because that loads the same way in Metro, Node and the browser, without file access.

**Loading.** `loadGeoid()` loads the grid with `import()`. On the web it is a file of its own, which the page does not request until something asks for an elevation.

**Names.** An `altitude` is above the ellipsoid, an `elevation` is above sea level. What is stored stays an altitude; elevations are computed when they are shown or exported. `GpxPoint` now has an `elevation` and refuses an `altitude`, so writing a recorded point without converting it does not compile.

**GPX gets elevations.** The schema says only "Elevation (in meters) of the point" for `ele`, but its `geoidheight` is the "Height (in meters) of geoid (mean sea level) above WGS84 earth ellipsoid. As defined in NMEA GGA message", and that message gives the height above sea level next to it. [OsmAnd](https://github.com/osmandapp/OsmAnd/blob/cebde6d9cc1442ba480820ffe1bce6add7f6ade4/OsmAnd/src/net/osmand/plus/OsmAndLocationProvider.java#L616) and [OpenTracks](https://github.com/OpenTracksApp/OpenTracks/blob/3c23a9f5400c7b5b914a221469d76cc019a18296/src/main/java/de/dennisguse/opentracks/services/handlers/AltitudeCorrectionManager.java) convert to sea level when they receive a fix. For Garmin and Strava no primary source was found.

**Licence.** NGA's pages name no licence for the model, only a disclaimer of warranty. As a work of the US government it has no copyright in the United States ([17 U.S.C. § 105](https://www.law.cornell.edu/uscode/text/17/105)), and PROJ distributes the same model as [public domain](https://cdn.proj.org/us_nga_README.txt). GeographicLib is under the MIT licence and names no separate one for its data files, which hold NGA's heights rounded to 3 mm; none of its code is used. No notice is required; the generated file names both sources.

## Consequences

- The APK grows by 588 KB, from 32.87 to 33.46 MB: it stores the JavaScript bundle without compression. The web page grows by a separate file of 586 KB (252 KB with gzip), not loaded at present.
- Loading takes about 20 ms in Node on the development host (Core i5-7260U), and 100,000 elevations take 5 to 12 ms. With V8's interpreter alone (`--jitless`), which is closer to Hermes, both take 0.10 to 0.16 s. It has not been measured on Hermes.
- The loaded grid takes 1.2 MB of memory.
- Someone who imports a GPX file has to add `height()` to its elevations before storing them as altitudes.
- A new model or grid changes the elevations of old recordings, but not what is stored.
