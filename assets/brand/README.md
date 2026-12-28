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
| `brand-mark/lockup-horizontal.svg` | `02_brand_mark/mkfa_step2_05_lockup_horizontal.svg` | the About screen, by way of `apps/mobile/src/about/lockup.ts`, written by `make illustrations` (ADR-1174) |
| `illustrations/empty-recordings.svg` | `06_illustrations_and_banner/mkfa_step6_01_empty_recordings.svg` | the empty list of recordings, by way of `apps/mobile/src/illustrations/shapes.ts`, written by `make illustrations` (ADR-1146) |
| `illustrations/no-signal.svg` | `06_illustrations_and_banner/mkfa_step6_02_no_signal.svg` | a map without data and with nothing on it, by way of the same file (ADR-1146) |
| `illustrations/project-banner.svg` | `06_illustrations_and_banner/mkfa_step6_03_project_banner.svg` | top of the [README](../../README.md) |
