# ADR-1208: Kind and position of a saved place come from a file in the app, made from Overture Maps and OpenStreetMap

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

An entry of a saved list has a name and a position hint, but no kind and no position (ADR-1207). Crossing a list with "restaurants" or "places to hike" (#211) needs both. Google's Places API may not be used with a map that is not Google's, and there is no backend online. For now the area is Wisconsin and Minnesota.

The figures are in [docs/research/place-data.md](../research/place-data.md). Of 100 public places, 54 got the right kind and 47 of them the right position; 5 more got a neighbour among restaurant, cafe and bar; 10 got a wrong answer and 31 none. The position hint is typically 3 km off, 11 km at most for 99%, missing for one place in ten and nonsense for 3%.

## Decision

**Each kind has one source.** Places outdoors (to hike, park, water, camping) come from OpenStreetMap, which has almost eight times as many records of nature reserves. All other kinds come from Overture Maps, which has four times as many records of restaurants. Because no kind is mixed, the share-alike rule of the ODbL applies to the outdoor file only.

**Two files in the app**, 3.8 MB for both states (businesses 3.3 MB with 193,729 places, outdoors 0.5 MB with 27,149). Nobody learns which places are saved, and the lookup works without a signal. More states come as one file each, downloaded by the user, when there is a need: the whole US would be about 70 MB (calculated).

**Matching** is by the words of the name within 12 km of the hint. Records of the same name that lie apart give the kind they share and no position. ADR-1209 says what counts as sure and what is only suggested, and replaces the rates above.

**The name speaks too.** Words such as "State Park", "Trailhead" or "Natural Area" give the kind "place to hike" whatever the category says, and also without a match.

**No hint, no lookup.** By its name alone a place is not matched: 90 of 1,000 places elsewhere would be found here by mistake.

**What was not found says why:** no match, seems to be outside the covered area, or position not known. The files carry the outlines of their states for this, from the US Census Bureau (public domain), so that the business file holds nothing of OpenStreetMap. Such places are imported, shown and counted as "kind not known", and looked up again when a state is added.

**Licences.** The files lie beside the code with licences of their own: ODbL for the outdoor file, CDLA Permissive 2.0 with the notices of the sources for the other. The MIT licence does not cover them. The About screen credits both and links to their terms and to Foursquare's notice.

**Reading.** The places lie in squares of 0.25°, packed one by one, with a list of all words and where they occur. Only the packed file, that list and eight squares of each file are in memory: about 16 MB for both files, measured with Node.js on a PC, where a lookup with a hint takes 15 ms and one by name alone 53 ms. On a phone this has not been measured. The JavaScript of the app is much slower, so it reads and looks up in steps (ADR-1211).

**Upkeep.** `make places` makes the files from pinned sources; the files are committed, because Overture deletes releases after 60 days and OpenStreetMap US keeps only the newest. It stops when a source is not the pinned one, or when a category it relies on is gone.

Rejected: a service asked per place (it would receive the list, and the public ones do not allow it as a backend of an app); reading parts of a hosted file by area (the host would see where the saved places are); Foursquare's own data (needs an account; part of it is in Overture); one source for everything (fewer right answers in the large sample); filling gaps of one source with the other (would put the business file under the ODbL as well).

## Consequences

- About a third of the places has to be set by hand, or stays "not known". #213 is needed together with #209.
- Trailheads are mostly missing (81 of 100). The name often gives the kind, but not the position.
- A match is not shown as certain: its name and source are visible, and it can be changed.
- The data is as old as the app, and the app grows by about 10%.
- Two more sources to credit, and a breaking change of Overture's categories is possible every quarter.
- If the first real import has clearly more wrong answers than measured, the threshold and this decision are looked at again before #211 is released.
