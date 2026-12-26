# ADR-1059: The browser records while the page is open, one tab at a time, into IndexedDB

- **Status:** Accepted
- **Date:** 2026-12-25

## Context

The browser build showed only made-up recordings. A browser gives positions to a page that is open and visible, which is enough for a walk with the phone in hand (#59).

ADR-0001 rules out recording in JavaScript, because it can be suspended while the phone is locked. That stays true for the apps. In a browser there is nothing else, so the limits are stated before Start instead. ADR-1010 says that the page must not store private data while previews of pull requests share its origin; this record changes that for recordings.

Read on 2026-12-25:

- The [Geolocation specification](https://w3c.github.io/geolocation/) gives positions to visible pages in a secure context only. A hidden page waits.
- It defines `altitude` as "the height of the position, specified in meters above the WGS84 ellipsoid". Not every browser does that; see below.
- [Safari deletes](https://webkit.org/tracking-prevention/) IndexedDB and all other storage written by scripts after 7 days of use without an interaction with the site. A page on the home screen is exempt.
- [Web Locks](https://w3c.github.io/web-locks/) belong to an origin and end with the page that holds them.

## Decision

**Same interface.** `recorder.web.ts` implements `Recorder`, so the screens are those of Android. Only the texts differ (`texts.web.ts`). It needs geolocation, IndexedDB and Web Locks; a browser without them has no button "Record" on the map (ADR-1058) and lists the examples. Recording goes on under the other screens of the page.

**Storage.** `browser/store.ts` follows `RecordingStore.kt`: one transaction per fix with [`durability: 'strict'`](https://developer.mozilla.org/en-US/docs/Web/API/IDBTransaction/durability), a unique index that allows one unfinished recording, append-only migrations. Segments are stored inside their recording. The page asks for [persistent storage](https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist) when recording begins; the browser may refuse.

**Who records.** The page that records holds a Web Lock. An unfinished segment with the lock held elsewhere is being recorded in another tab, which can be watched but not stopped from here. Without a holder the recording was interrupted. The browser frees the lock when a page is closed, loaded again or crashes, so nothing has to be written at that moment. A paused recording holds no lock and can go on in any tab.

**Hidden page and locked phone.** Nothing is recorded. A pause of more than 15 s in a segment is a gap by the rule of ADR-1005. The page asks for a [screen wake lock](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API), says so when it gets none, and asks again when it becomes visible. It also starts watching the position anew then.

**Silence and rough positions.** The watch has no timeout. When nothing has come for 15 s, or the browser reports an error, the screen says that nothing is being recorded. A position accurate to no better than 100 m is stored like any other, and the screen says how rough it is: a computer without a receiver may be off by kilometres.

**Altitude** is stored above the ellipsoid (ADR-1036). What the browsers do, by their source code:

| Browser | Altitude |
|---|---|
| Chrome on Android | [`Location.getAltitude()`](https://github.com/chromium/chromium/blob/main/services/device/geolocation/android/java/src/org/chromium/device/geolocation/LocationProviderAdapter.java): ellipsoid |
| Chrome on macOS | [`ellipsoidalAltitude`](https://github.com/chromium/chromium/blob/main/services/device/public/cpp/geolocation/location_manager_delegate.mm): ellipsoid |
| Chrome on Windows | [Ellipsoid, or none](https://github.com/chromium/chromium/blob/main/services/device/geolocation/win/location_provider_winrt.cc) |
| Firefox on Android | [`Location.getAltitude()`](https://github.com/mozilla-firefox/firefox/blob/main/mobile/android/geckoview/src/main/java/org/mozilla/gecko/GeckoAppShell.java): ellipsoid |
| Safari, and every browser with Apple's engine | [`CLLocation.altitude`](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/Modules/geolocation/cocoa/GeolocationPositionDataCocoa.mm): [sea level](https://developer.apple.com/documentation/corelocation/cllocation/altitude) |
| Firefox on macOS | [`CLLocation.altitude`](https://github.com/mozilla-firefox/firefox/blob/main/dom/system/mac/CoreLocationLocationProvider.mm): sea level |

For the last two the height of the geoid (ADR-1036) is added before storing. The app takes the same height off again for an elevation, so the elevation shown is exactly the one the browser gave. They are recognised by `navigator.vendor` and the user agent, since nothing in the position tells. Until the grid has loaded, fixes are stored without an altitude. Other values the browser does not give are left out.

**Time** is the position's own. One that is more than a day off the device's clock is read as counted from 2001, Apple's epoch, and if that does not fit either, the time of arrival is used. This is a precaution: the engines above all count from 1970.

**The first position** of a segment is not stored when its time is before the segment (#75). While another page follows the position, [Chromium](https://github.com/chromium/chromium/blob/main/services/device/geolocation/geolocation_provider_impl.cc) hands a new listener the last position it has, whatever `maximumAge` says. It may lie elsewhere, and made the moving time longer than the duration. It is not given the time of the start instead, because nobody was measured there then. Later positions are stored whatever their time: a receiver whose clock is behind the device's would otherwise lose more than one position.

**Examples** are screens of their own under `#/examples`, marked as made up. The list offers them only while it is empty.

**Privacy.** Recordings are sent nowhere. Single positions are, once somebody has switched on the owners of the land (ADR-1083). Nothing about them is logged or part of an error message. The page says before Start where they are and what deletes them.

- The database and the lock are named after the path, `mkfa/mkfa/` or `mkfa/mkfa/pr-N/`, so a preview neither shows nor changes the recordings of the live page by accident.
- *This is no protection against intent.* All pages under `theraccoonbear.github.io` share one origin, including the previews and any other project site of the account. A script on one of them can read and delete these recordings. Previews come only from people who can push to this repository (ADR-1010). This is an open risk, taken provisionally because it is reversible, and the page says so before Start. Whether the live page gets an origin of its own, which would end the risk, is the owner's decision and has not been made.
- Sign-ins must still not be stored there, and the origin still must not be in `AUTH_REDIRECTS` (ADR-1010, ADR-1014).
## Consequences

- When a pull request is closed its preview goes, but recordings made there stay in the browser, out of reach. The live page is the one to use.
- Safari may delete recordings after 7 days without a visit. A copy is one download as GPX (ADR-1042) per recording, until recordings are synced (#44).
- A browser that reports a position only when it changes leaves gaps while standing still, also at the start, when the position it had before is not stored.
- An old first position is not recognised when the receiver's clock is ahead of the device's by more than the position's age.
- In a new version of the browsers the table can be wrong. An altitude off by the height of the geoid, 35 m in Wisconsin, is the sign.
