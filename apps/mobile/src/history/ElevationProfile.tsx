import { profileColumns, type TrackElevation } from '@mkfa/core';
import { useMemo, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import {
  formatDistance,
  formatHeight,
  heightUnit,
  spokenDistance,
  spokenHeight,
  unitLength,
} from '../format';
import { useUnits, type Units } from '../units';
import { distanceTicks, heightTicks } from './axis';
import { colours, withOpacity } from '../colours';

/** Metres; the error of a position is too large a part of anything shorter. */
export const SHORTEST_PROFILE = 100;
/** Metres the height axis covers at least: see heightTicks. */
const LEAST_HEIGHT = 50;

const HEIGHT = 160;
const LINE = 2;
/** More columns are not drawn: they get wider instead. */
const MOST_COLUMNS = 200;
const FONT_SIZE = 12;

/**
 * The elevation over the distance, drawn with plain views (ADR-1041). For a
 * screen reader it is one image with a sentence.
 */
export function ElevationProfile({
  elevation,
  length,
}: {
  elevation: TrackElevation;
  /** Metres. */
  length: number;
}) {
  const units = useUnits();
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);

  const line = Math.ceil(FONT_SIZE * 1.4 * fontScale);
  /** Enough for digits of any of the system fonts. */
  const widthOf = (label: string) => Math.ceil(label.length * FONT_SIZE * 0.7 * fontScale);
  const widest = (labels: readonly string[]) => Math.max(...labels.map(widthOf));

  const unit = heightUnit(units);
  const heights = heightTicks(
    elevation.lowest.elevation / unit,
    elevation.highest.elevation / unit,
    Math.min(4, Math.max(1, Math.floor(HEIGHT / (line * 1.5)))),
    LEAST_HEIGHT / unit,
  ).map((tick) => ({ metres: tick * unit, label: formatHeight(tick * unit, units) }));
  const bottom = heights[0]?.metres ?? 0;
  const top = heights.at(-1)?.metres ?? 0;
  const gutter = widest(heights.map(({ label }) => label)) + 8;
  const room = Math.max(0, width - gutter);

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={describe(elevation, length, units)}
      onLayout={({ nativeEvent }) => setWidth(Math.floor(nativeEvent.layout.width))}
      style={{ height: HEIGHT + 2 * line + 4, paddingTop: line / 2 }}
    >
      {room > 0 && (
        <>
          {heights.map(({ metres, label }) => (
            <View
              key={label}
              style={[styles.tick, { top: ((top - metres) / (top - bottom)) * HEIGHT }]}
            >
              <Text
                numberOfLines={1}
                ellipsizeMode="clip"
                style={[styles.label, { width: gutter - 8, height: line, lineHeight: line }]}
              >
                {label}
              </Text>
              <View style={[styles.grid, { left: gutter, top: line / 2 }]} />
            </View>
          ))}
          <View style={[styles.plot, { left: gutter, top: line / 2 }]}>
            <Columns elevation={elevation} length={length} room={room} bottom={bottom} top={top} />
          </View>
          <DistanceAxis
            length={length}
            room={room}
            units={units}
            widthOf={widthOf}
            line={line}
            left={gutter}
          />
        </>
      )}
    </View>
  );
}

function Columns({
  elevation: { lines },
  length,
  room,
  bottom,
  top,
}: {
  elevation: TrackElevation;
  length: number;
  room: number;
  bottom: number;
  top: number;
}) {
  const count = Math.min(MOST_COLUMNS, room);
  const columns = useMemo(() => profileColumns(lines, length, count), [lines, length, count]);
  const y = (metres: number) => ((metres - bottom) / (top - bottom)) * HEIGHT;
  // On whole pixels, so that no seams show between the columns.
  const x = (column: number) => Math.round((column / count) * room);
  return columns.map((ranges, i) => {
    const place = { left: x(i), width: x(i + 1) - x(i) };
    const highest = ranges.at(-1);
    return (
      highest && (
        <View key={i} style={[styles.column, place]}>
          <View style={[styles.fill, { height: y(highest.high) }]} />
          {ranges.map(({ low, high }) => (
            <View
              key={low}
              style={[
                styles.line,
                { bottom: y(low) - LINE / 2, height: Math.max(LINE, y(high) - y(low) + LINE) },
              ]}
            />
          ))}
        </View>
      )
    );
  });
}

function DistanceAxis({
  length,
  room,
  units,
  widthOf,
  line,
  left,
}: {
  length: number;
  room: number;
  units: Units;
  widthOf: (label: string) => number;
  line: number;
  left: number;
}) {
  const unit = unitLength(units);
  const labels = (most: number) => {
    const { ticks, digits } = distanceTicks(length / unit, most);
    return ticks.map((tick) => {
      const label = formatDistance(tick * unit, units, digits);
      const width = widthOf(label);
      const at = ((tick * unit) / length) * room;
      // Centred under its place, but never beyond the right edge.
      return { label, width, start: Math.min(at - width / 2, room - width) };
    });
  };
  const fitting = [6, 5, 4, 3, 2].map(labels).find((row) =>
    row.every(({ start }, i) => {
      const before = row[i - 1];
      return !before || start >= before.start + before.width * 1.2;
    }),
  );
  return (fitting ?? labels(1)).map(({ label, width, start }) => (
    <Text
      key={label}
      numberOfLines={1}
      ellipsizeMode="clip"
      style={[
        styles.label,
        styles.distance,
        { left: left + start, top: HEIGHT + line + 4, width, height: line, lineHeight: line },
      ]}
    >
      {label}
    </Text>
  ));
}

function describe(
  { first, last, lowest, highest }: TrackElevation,
  length: number,
  units: Units,
): string {
  const height = ({ elevation }: { elevation: number }) => spokenHeight(elevation, units);
  const at = ({ distance }: { distance: number }) => spokenDistance(distance, units);
  return (
    `Elevation profile over ${spokenDistance(length, units)}. Starts at ${height(first)}, ` +
    `lowest ${height(lowest)} at ${at(lowest)}, highest ${height(highest)} at ${at(highest)}, ` +
    `ends at ${height(last)}.`
  );
}

const styles = StyleSheet.create({
  tick: { position: 'absolute', left: 0, right: 0 },
  label: { color: colours.gray, fontSize: FONT_SIZE, textAlign: 'right' },
  grid: { position: 'absolute', right: 0, height: 1, backgroundColor: colours.lightContour },
  plot: { position: 'absolute', right: 0, height: HEIGHT },
  column: { position: 'absolute', top: 0, bottom: 0 },
  fill: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: withOpacity(colours.raspberry, 0.12),
  },
  line: { position: 'absolute', left: 0, right: 0, backgroundColor: colours.raspberry },
  distance: { position: 'absolute', textAlign: 'center' },
});
