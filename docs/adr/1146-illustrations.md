# ADR-1146: The no-signal illustration shows only on a map with nothing drawn on it

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

#138 asks for two illustrations of the brand kit: the one for empty recordings in the empty list, and the one for no signal in `MapNotice.tsx`, with the texts kept. It leaves open their size and where on a map the second one lies.

Both are 1024 x 1024 with a Topo Paper ground and a small symbol in the middle: at 48 dp, the height of a notice, the badge of the no-signal one is 9 dp wide and cannot be read. At a readable size it would cover the route, the position or the parcel, which without the tile server are all that the map shows (ADR-1032).

## Decision

- **Empty list:** 240 dp, above "There are no recordings yet."
- **No signal:** up to 240 dp, less where the map is less high, in the middle of a map that has no data at all (`plain`) and nothing drawn on it: no route, followed route, position, chosen place, parcel or marked point. As soon as there is one, the picture goes and the notice stays. The map without data has the illustration's ground colour, so no edge shows.
- It takes no touches and no room: the notice, the numbers and the controls lie above it and stay where they were.
- A map with gaps keeps the notice alone, because parts of it are there.
- **Drawing:** the SVGs become data (`make illustrations`) that `react-native-svg` draws, as for the interface icons, with every shape and colour of the kit. Screen readers skip them, because the text beside them says the same.

Rejected: a small illustration inside the notice, which cannot be read; a crop to the badge, which changes the artwork; the kit's PNGs, 162 KB instead of 12 KB of data.

## Consequences

- The picture for no signal is seen on the first screen and on the recorder before the first position, not on a recording or an opened file.
- It stands for "the map is not available", which can also have another cause than a missing signal, such as a server that is down.
- The app has no dark theme. The illustrations have a light ground of their own and would show as light squares in one.
