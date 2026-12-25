# ADR-1058: The browser build opens on a map and asks the land sources itself

- **Status:** Accepted; extended to the county parcels on 2026-12-25 (#69) and to the Android app by ADR-1094
- **Date:** 2026-12-24

## Context

The browser build opened on a made-up route. It should answer "is this public land?" (#58), but the backend has no public address yet, and ADR-0002 lets the app ask only the backend.

PAD-US needs no key, is in the public domain (ADR-1008), and its service allows requests from any web page. Checked on 2026-12-25: it answers a POST with `access-control-allow-origin: *`, and a preflight allows only the headers `Content-Type`, `Authorization` and `X-Esri-Authorization`. A request with a `user-agent` of its own would therefore fail in browsers that send it.

## Decision

**An exception to ADR-0002, for the browser build only.** The page asks PAD-US and the parcel services of Wisconsin and Minnesota directly. The parcels were left out at first and added when the owner of the project turned them on (ADR-1008, ADR-1019). Both services allow a POST from any page, checked in a browser on 2026-12-25; the requests need no preflight. When the backend has an address, whether the browser should use it is decided again.

**One adapter each.** The adapters, the ArcGIS client and the lookup with its cache are in `packages/core/src/land`, exported as `@mkfa/core/land`. They get `fetch` from outside and use nothing that only Node has. The backend adds its `user-agent` and its log; the page adds neither.

**The first screen** in the browser is `land/MapScreen.web.tsx`. On Android and iOS it is still the recorder (ADR-1040). `LandPanel` knows neither the map nor the platform, so the apps can show it later. The button "Record" appears where there is a recorder.

**One headline from all sources.** Each source is asked on its own and shown as soon as it answers, so a slow or failed one holds nothing back. The headline says "public land" when PAD-US does by the rule below, or when every parcel there has an owner that is known to be a public body. Otherwise it names the owner "according to the county parcel data". It says "unknown" only when every source asked has answered without an entry.

**What counts as public in PAD-US.** An area there has the category "Fee" and an owner that is a federal, state, regional, local or territorial body; the manager's type is used where the owner is not known. Every other match in PAD-US says that the land can be private, and an easement, a designation and a proclamation boundary are named as such. No entry is "unknown", a failure is a failure (ADR-0002).

**Privacy.**

- The browser is asked for the position only after "Where am I". A position or a tapped place goes to the services that cover it, in the body of a POST. Esri hosts PAD-US and the Wisconsin parcels, the Metropolitan Council its own. The screen says so. The page logs nothing.
- Unlike with the backend, the services see the user's address together with the place. They are told no more than that: the position is rounded to about a metre, as in the backend.
- The last place looked at is kept in `localStorage` to 0.01° (about a kilometre) and at most zoom 13, because previews share the origin (ADR-1010) and the exact place is often a home.

**Limits.** A double tap zooms and asks nothing. Answers are kept in memory for the time that each source sets, at most 30 places a minute are asked about, and a lookup may take 30 s, because the service took 12 s for one point on 2026-12-25, where it usually takes less than one.

## Consequences

- The questions are answered in a browser without a backend. Outside Wisconsin and the three Minnesota counties only PAD-US answers, and it has gaps: it has nothing for the Wisconsin State Capitol, and its outline of Fort Snelling State Park leaves out Snelling Lake.
- If a service stops allowing other pages, its lookup fails visibly in the browser, and only there.
- PAD-US's service has a limit that callers seem to share. A single query for outlines, not used by the app, was refused on 2026-12-25 with "API calls for large geometry quota exceeded (61)! maximum allowed (60) per Minute". No lookup of a point was refused, but one could be; it would show as a failure with "Try again".
- The limit counts per page and is lost on a reload.
- On a computer the position often comes from the network and can be wrong by kilometres. The circle and a sentence say how far.
