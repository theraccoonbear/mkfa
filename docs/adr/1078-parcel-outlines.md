# ADR-1078: The browser build draws the parcel that was asked about

- **Status:** Accepted
- **Date:** 2026-12-25

## Context

The answer to "who owns this land?" named the owner but not how far the land reaches. The boundary should be on the map, so that one sees when it comes near (#78).

Both parcel services give the geometry in the query that already gives the owner. What their parameters and answers mean is documented by Esri:

- [Query](https://developers.arcgis.com/rest/services-reference/enterprise/query-feature-service-layer/): `outSR` is the reference system of the geometry, `geometryPrecision` the number of decimal places, and `maxAllowableOffset` how far the service may generalise, in the units of `outSR`.
- [Geometry objects](https://developers.arcgis.com/rest/services-reference/enterprise/geometry-objects/): a polygon is one list of rings. Outer rings run clockwise, holes counterclockwise, and the last point repeats the first.

Sizes on 2026-12-25: 0.6 to 1.6 kB at five landmarks. The parcels with the longest boundaries, which are roads and rivers, take up to 5.9 MB in Wisconsin, 1.5 MB when generalised as below, and at most 53 kB generalised in Minnesota.

## Decision

- **One query** asks for owner and geometry, in WGS 84 with six decimal places and `maxAllowableOffset` 0.00001. The line is therefore at most 1.2 m from the one in the service: 1.1 m by generalising and 0.1 m by rounding. That is less than its own width up to zoom 16, and less than any fix is accurate.
- **The outline never costs the owner.** When the service refuses the query, leaves records out, or answers with more than 512 kB, the same query is sent once more without geometry. A malformed geometry is left out.
- **Rings are sorted** into parts and holes by their direction. The tests compare the result with the GeoJSON of the same service, which does this sorting itself.
- **Not in the backend.** The adapters ask for outlines only when told to (`ParcelOptions`). The backend does not: nothing uses its answer for drawing yet, and its cache would grow. It can be turned on there with one option.
- **Not for PAD-US**, whose service refused large geometry queries (ADR-1058).
- **Look.** A line in almost black with a white edge, and a light grey fill, under the marks of the place and the position. Brightness, not hue, sets it apart from the route and from roads. Records with the same outline, such as the units of a condominium, are drawn once.
- **View.** The map stays as it is when a boundary is on it. If the parcel is smaller than 40 pixels, the map goes closer, to zoom 18 at most and never past the circle of the position. If no boundary is in view, it goes out around the place until the nearest one is: on foot that one matters, not the whole of a large forest. A map moved by hand since the question stays.

## Consequences

- A few parcels of roads and rivers in Wisconsin have an owner but no outline, after two requests.
- The outline is that of one parcel. A park consists of many, so a line does not mean that the land beyond it has another owner.
- Parcel maps are approximate themselves; the panel says so.
