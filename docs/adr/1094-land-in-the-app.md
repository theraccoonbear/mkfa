# ADR-1094: The Android app opens on the map and asks the land services itself

- **Status:** Accepted
- **Date:** 2026-12-25

## Context

The Android app recorded but could not say whose land one is on (#94). ADR-0002 lets the app ask only the backend, and ADR-1058 and ADR-1083 make an exception for the browser. The backend still has no public address, and the lookup is most useful outdoors, with the phone in the hand.

## Decision

**The exception of ADR-1058 now covers the Android app.** It asks PAD-US and the parcel services directly, with the same adapters, limits, cache and rounding. When the backend has an address, whether browser and app should use it is decided again for both.

**Shared screens.** The first screen (`land/MapScreen.tsx`) and the line while recording (`land/ParcelHere.tsx`) are the same code on all platforms, and so are the shapes and layers on the map and the choice of the view. Only the map view, the source of the position and the place where the last area is kept have a file for the browser and one for the apps.

**The app opens on the map**, as in the browser, but on the recorder when a recording is unfinished: Android may have ended the app meanwhile, and an interruption has to be seen (ADR-1005).

**One position** comes from the recorder module: `LocationManager`'s own request for a single fix, from the GPS provider like a recording. It needs no dependency and no Google service, and ends by itself after about 30 s. The location is asked for only after "Where am I", without the question about notifications. Therefore a recording explains and asks at its first start, although the location may be allowed already. An approximate location is refused: it can be kilometres off, on another owner's land.

**Without a connection** the answer is "No connection", as soon as the request fails; Android fails it at once when the phone has no network. It is told apart from a service that refuses or takes too long. With a weak signal a request may still take 30 s. Expo's `fetch` on Android lost a failure that came at once, and the answer was then a failed lookup after 30 s (#161). Until a version of Expo has [the correction](https://github.com/expo/expo/pull/56040), `apps/mobile/expo-fetch-order.sh` makes it in the installed package before each build, and fails when an update has changed the lines.

**Privacy.** The services see the address of the phone's connection together with the place, as they do from a browser. The first screen and the text before switching on say what is sent to whom. The app keeps the last area to about a kilometre, in its cache, which is not in Android's backups. No code logs a position; the emulator test looks for one.

**On the map** north stays up: with two fingers and gloves a map is easily turned by mistake, and the choice of the view counts on it.

**iOS stays on the recorder's screen.** It has no recorder module and so no position, and its simulator check reads the example route (ADR-1006).

**Tests.** The stand-in for the tile server also answers for the land services, with what was recorded from them at public landmarks. The emulator test asks for the position, first without and then with a connection, and looks for the owner and the outline on both screens.

## Consequences

- The services see requests from phones, each with its own address, and none can be told apart as one app. If one of them refuses that, the lookup fails visibly in the app until the backend is online.
- An update of the app is needed when a service changes its address or fields, which ADR-0002 wanted to avoid.
- Indoors "Where am I" can end without a position. Tapping the map still works.
- On Android the recorder no longer stays mounted under the other screens, which ADR-1040 decided when it was the first one. Going back to it reads the recording again, as in the browser.
