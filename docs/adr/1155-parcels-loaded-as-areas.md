# ADR-1155: For alerts, parcels are loaded as areas of 1 km

- **Status:** Proposed
- **Date:** 2026-12-28

## Context

The land alerts of #155 need the parcel outlines around a walker before a boundary is crossed. #155 makes measuring area queries a gate before any alert is built. The figures are in [docs/research/parcel-area-loading.md](../research/parcel-area-loading.md): all three parcel services answer area queries, with at most 2,000 records a request, and responses in dense places and single road parcels in Wisconsin exceed the 512 KiB that the client accepts.

## Decision

Proposed; nothing is built yet.

- **Box.** A square of 1 km whose centre is snapped to a grid of 250 m. The next box is loaded when the position is within 200 m of an edge.
- **Query.** The fields and outline parameters of the point query, `maxAllowableOffset` 0.00001 included.
- **Paging.** While an answer says `exceededTransferLimit`, the next page is asked at the number of records received so far. Records are identified by layer and id, repeats dropped. A page can be short.
- **Complete or failed.** A load is complete when the last page of every layer is not cut off. It has failed when a page fails, a record has no outline, or a layer needs more than four pages. A count is not used as a check: it can include parcels outside the box.
- **Limits of its own.** An area response may be 4 MB (the largest page measured was 0.94 MB, the longest parcel on record 1.5 MB), and has a time limit of its own rather than the 6 s of a point lookup. The point query keeps 512 KiB.
- **No retry without geometry.** A failed area query is not repeated without outlines.

## Consequences

- Calculated for a walk at 5 km/h: about 17 loads an hour, up to 1.6 MB compressed in a city and under 0.1 MB in open land.
- The services see a square of about 250 m for each load instead of a point. This changes what ADR-1083 says is sent, and needs new text at the switches.
- The request limit that Wisconsin's service reports is shared with every other user of its publisher. No published limit was found for any source.
- A box of 500 m would need one request everywhere measured but twice the loads; one of 2 km up to five requests and 4 MB a load.
