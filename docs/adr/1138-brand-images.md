# ADR-1138: The app's PNG icons are rendered from the brand SVGs by a pinned rasteriser, and committed

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

#138 applies the brand kit. Expo takes the app icon, the layers of the Android adaptive icon, the launch image and the favicon as PNG files only. The kit has a PNG beside every SVG, but all of them are opaque RGB: the adaptive foreground and the launch image carry the raspberry ground, and the themed (monochrome) variant is dark ink on white. Android uses only the opacity of the monochrome layer, so the kit's PNG would show as a full square; the foreground and the launch image need a transparent ground so that the background colour, the mask and the system's animation work. The notification icon is a vector drawable of the recorder module, not a PNG.

## Decision

**The SVGs are the sources.** They are committed unchanged under `assets/brand/`; the kit's zip and its PNGs are not.

**One script renders the PNGs.** `tools/brand/render.ts`, run by `make brand` in the pinned Node container, renders with `@resvg/resvg-js` 2.6.2, pinned in `tools/brand/package-lock.json` and installed only for this target. It writes to `apps/mobile/assets/`:

| PNG | From | Change |
| --- | --- | --- |
| `icon.png`, 1024 px | `app-icon/app-icon.svg` | none; opaque, as the App Store asks |
| `adaptive-foreground.png`, 1024 px | `icon-variants/android-foreground.svg` | its full-size ground rectangle removed; the colour `#A61E4D` becomes `android.adaptiveIcon.backgroundColor` |
| `adaptive-monochrome.png`, 1024 px | `icon-variants/android-themed.svg` | darkness becomes opacity, the white ground and the white gaps become transparent |
| `splash-icon.png`, 1024 px | `icon-variants/launch-screen.svg` | ground removed and cut to the square of the symbol; the ground becomes the splash background colour |
| `favicon.png`, 48 px | `icon-variants/favicon.svg` | none; Expo makes `favicon.ico` from it at 16, 32 and 48 px |

The script replaces exact pieces of the SVG text and stops when one is not found once, so a changed kit file fails loudly instead of rendering something else. It writes the PNG itself with `node:zlib`, as RGB when every pixel is opaque and RGBA otherwise.

**The PNGs are committed.** The APK, iOS and browser builds read them as they are and need no rasteriser; `make brand` is run again when a source SVG changes. `apps/mobile/test/brandAssets.test.ts` checks the committed files against what the platforms ask: size, opacity of the icon, transparency of the layers.

**The launch screen comes from `expo-splash-screen`.** Expo SDK 58 configures it only through that package's plugin (`~58.0.16`, the version of `expo/bundledNativeModules.json`): raspberry ground, the symbol 160 dp wide, about the share of the screen width it has in the kit's launch screen.

**The notification icon is converted by hand.** The kit's 24 x 24 notification SVG becomes `recorder_notification.xml`, a white vector drawable; the dark centre of the diamond becomes a hole through a clip path, since Android draws the silhouette in one colour.

## Consequences

- Adding or changing a PNG needs `make brand` and the network once, for the install.
- The kit's own PNGs could have been committed as they are, without a rasteriser; they were not usable for the adaptive, monochrome and launch images, and a mix of copied and rendered files would have two origins.
- Rendering differs slightly between rasterisers; the committed PNGs are those of resvg 2.6.2.
