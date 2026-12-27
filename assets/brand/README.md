# Brand assets

The visual identity of mkfa: app icon, brand mark, icon variants, interface icons, map symbols and illustrations. Colours, typography and the order of the icon and symbol sheets are in [COLORS_AND_SPEC.md](COLORS_AND_SPEC.md). The plan for applying them is #138.

## Origin and licence

- The graphics come from a brand kit made for this project with a generative design tool and approved by the repository owner for the app and the repository.
- They are distributed under the repository's licence ([LICENSE](../../LICENSE)).
- The wordmark is set in Archivo Black, which is under the SIL Open Font License 1.1. It is outlined to paths in every SVG, so no font file is shipped or needed.

## Files

The SVGs are the sources. They are copied from the kit unchanged, with shorter file names, into folders named like the kit's: `app-icon`, `brand-mark`, `icon-variants`, `interface-icons`, `map-symbols`, `illustrations`. A folder appears when a step of #138 first uses one of its files. The kit itself, a zip archive, is not committed.

| File | Kit file | Used in |
| --- | --- | --- |
| `map-symbols/sheet.svg` | `05_map_symbols/mkfa_step5_map_symbols.svg` | source of the five below, split by `make symbols` (ADR-1139) |
| `map-symbols/01-current-position.svg` | from the sheet | `positionCircles` in `apps/mobile/src/mapStyle.ts`, drawn as circles |
| `map-symbols/02-start-point.svg` | from the sheet | `apps/mobile/assets/map/route-start.png` at 1x, 2x and 3x, `apps/mobile/src/mapSymbols.ts` |
| `map-symbols/03-end-point.svg` | from the sheet | `route-end.png`, `mapSymbols.ts` |
| `map-symbols/04-corrected-gps-point.svg` | from the sheet | `fix-corrected.png`, `mapSymbols.ts` |
| `map-symbols/05-left-out-gps-point.svg` | from the sheet | `fix-left-out.png`, `mapSymbols.ts` |
| `map-symbols/terrain-test.svg` | `05_map_symbols/mkfa_step5_map_symbols_terrain_test.svg` | reference only: the symbols on three grounds |
| `illustrations/project-banner.svg` | `06_illustrations_and_banner/mkfa_step6_03_project_banner.svg` | top of the [README](../../README.md) |
