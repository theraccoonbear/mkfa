# ADR-1058: The browser build opens on a map and asks PAD-US itself

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

The browser build opened on a made-up route. It should answer "is this public land?" (#58), but the backend has no public address yet, and ADR-0002 lets the app ask only the backend.

PAD-US needs no key, is in the public domain (ADR-1008), and its service allows requests from any web page. Checked on 2026-12-25: it answers a POST with `access-control-allow-origin: *`, and a preflight allows only the headers `Content-Type`, `Authorization` and `X-Esri-Authorization`. A request with a `user-agent` of its own would therefore fail in browsers that send it.

## Decision

**An exception to ADR-0002, for PAD-US in the browser build only.** The page asks the service directly. The parcel sources stay out of it: they are off for legal reasons (ADR-1008, ADR-1019), and their adapters stay in `server`. When the backend has an address, whether the browser should use it is decided again.

**One adapter.** The PAD-US adapter, the ArcGIS client and the lookup with its cache are in `packages/core/src/land`, exported as `@mkfa/core/land`. They get `fetch` from outside and use nothing that only Node has. The backend adds its `user-agent` and its log; the page adds neither.

**The first screen** in the browser is `land/MapScreen.web.tsx`. On Android and iOS it is still the recorder (ADR-1040). `LandPanel` knows neither the map nor the platform, so the apps can show it later. The button "Record" appears where there is a recorder.

**What counts as public.** The headline says "public land" only if an area there has the category "Fee" and an owner that is a federal, state, regional, local or territorial body; the manager's type is used where the owner is not known. Every other match says that the land can be private, and an easement, a designation and a proclamation boundary are named as such. No entry is "unknown", a failure is a failure (ADR-0002).

**Privacy.**

- The browser is asked for the position only after "Where am I". A position or a tapped place goes to the service, which Esri hosts, in the body of a POST. The screen says so. The page logs nothing.
- Unlike with the backend, the service sees the user's address together with the place. It is told no more than that: the position is rounded to about a metre, as in the backend.
- The last place looked at is kept in `localStorage` to 0.01° (about a kilometre) and at most zoom 13, because previews share the origin (ADR-1010) and the exact place is often a home.

**Limits.** A double tap zooms and asks nothing. Answers are kept in memory for a day, at most 30 places a minute are asked about, and a lookup may take 30 s, because the service took 12 s for one point on 2026-12-25, where it usually takes less than one.

## Consequences

- The question is answered in a browser without a backend, but only from PAD-US, which has gaps: it has nothing for the Wisconsin State Capitol, and its outline of Fort Snelling State Park leaves out Snelling Lake.
- If the service stops allowing other pages, the lookup fails visibly in the browser, and only there.
- The service has a limit that callers seem to share. A single query for outlines, not used by the app, was refused on 2026-12-25 with "API calls for large geometry quota exceeded (61)! maximum allowed (60) per Minute". No lookup of a point was refused, but one could be; it would show as a failure with "Try again".
- The limit counts per page and is lost on a reload.
- On a computer the position often comes from the network and can be wrong by kilometres. The circle and a sentence say how far.
