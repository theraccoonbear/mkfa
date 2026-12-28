# Brand assets

The visual identity of mkfa: app icon, brand mark, icon variants, interface icons, map symbols and illustrations. Colours, typography and the order of the icon and symbol sheets are in [COLORS_AND_SPEC.md](COLORS_AND_SPEC.md). The plan for applying them is #138.

## Origin and licence

- The graphics come from a brand kit made for this project with a generative design tool and approved by the repository owner for the app and the repository.
- They are distributed under the repository's licence ([LICENSE](../../LICENSE)).
- The wordmark is set in Archivo Black, which is under the SIL Open Font License 1.1. It is outlined to paths in every SVG, so no font file is shipped or needed.

## Files

The SVGs are the sources. They are copied from the kit unchanged, with shorter file names, into folders named like the kit's: `app-icon`, `brand-mark`, `icon-variants`, `interface-icons`, `map-symbols`, `illustrations`. A folder appears when a step of #138 first uses one of its files. The kit itself, a zip archive, is not committed. PNGs the platforms need are rendered from the SVGs and kept beside the code that uses them (ADR-1138).

| File | Kit file | Used in |
| --- | --- | --- |
| `app-icon/app-icon.svg` | `01_app_icon/mkfa_icon_01_jitter_to_clean_v3.svg` | `apps/mobile/assets/icon.png` (ADR-1138) |
| `icon-variants/android-foreground.svg` | `03_icon_variants/mkfa_step3_01_android_foreground.svg` | `adaptive-foreground.png`, without its ground |
| `icon-variants/android-themed.svg` | `03_icon_variants/mkfa_step3_02_android_themed.svg` | `adaptive-monochrome.png`, darkness as opacity |
| `icon-variants/android-notification.svg` | `03_icon_variants/mkfa_step3_03_android_notification.svg` | `recorder_notification.xml`, converted by hand |
| `icon-variants/favicon.svg` | `03_icon_variants/mkfa_step3_04_favicon.svg` | `favicon.png` |
| `icon-variants/launch-screen.svg` | `03_icon_variants/mkfa_step3_05_launch_screen.svg` | `splash-icon.png`, the symbol without its ground |
| `map-symbols/sheet.svg` | `05_map_symbols/mkfa_step5_map_symbols.svg` | source of the five below, split by `make symbols` (ADR-1139) |
| `map-symbols/01-current-position.svg` | from the sheet | `positionCircles` in `apps/mobile/src/mapStyle.ts`, drawn as circles |
| `map-symbols/02-start-point.svg` | from the sheet | `apps/mobile/assets/map/route-start.png` at 1x, 2x and 3x, `apps/mobile/src/mapSymbols.ts` |
| `map-symbols/03-end-point.svg` | from the sheet | `route-end.png`, `mapSymbols.ts` |
| `map-symbols/04-corrected-gps-point.svg` | from the sheet | `fix-corrected.png`, `mapSymbols.ts` |
| `map-symbols/05-left-out-gps-point.svg` | from the sheet | `fix-left-out.png`, `mapSymbols.ts` |
| `map-symbols/terrain-test.svg` | `05_map_symbols/mkfa_step5_map_symbols_terrain_test.svg` | reference only: the symbols on three grounds |
| `brand-mark/lockup-horizontal.svg` | `02_brand_mark/mkfa_step2_05_lockup_horizontal.svg` | the About screen, by way of `apps/mobile/src/about/lockup.ts`, written by `make illustrations` (ADR-1174) |
| `illustrations/empty-recordings.svg` | `06_illustrations_and_banner/mkfa_step6_01_empty_recordings.svg` | the empty list of recordings, by way of `apps/mobile/src/illustrations/shapes.ts`, written by `make illustrations` (ADR-1146) |
| `illustrations/no-signal.svg` | `06_illustrations_and_banner/mkfa_step6_02_no_signal.svg` | a map without data and with nothing on it, by way of the same file (ADR-1146) |
| `illustrations/project-banner.svg` | `06_illustrations_and_banner/mkfa_step6_03_project_banner.svg` | top of the [README](../../README.md) |
