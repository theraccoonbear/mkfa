import { ELEVATION_THRESHOLD, trackSplits, type Split, type Track } from '@mkfa/core';
import { TERRAIN_THRESHOLD } from '@mkfa/core/terrain';
import { useMemo, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { Button } from '../Button';
import {
  formatDistance,
  formatHeight,
  formatPace,
  formatSpeed,
  spokenDistance,
  spokenDuration,
  spokenHeight,
  spokenMinutes,
  spokenPace,
  spokenSpeed,
  unitLength,
  unitName,
} from '../format';
import { formatDuration } from '../record/elapsed';
import { useUnits, type Units } from '../units';
import { ElevationProfile, SHORTEST_PROFILE } from './ElevationProfile';
import type { Ground, Statistics } from './useStatistics';
import { colours } from '../colours';
import { Icon, type IconName } from '../Icon';

/** More rows than that would take long to appear, and are shown on request. */
const FIRST_SPLITS = 50;
/** Every source of the tiles with the words that it asks for. */
const TERRAIN_CREDITS = 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md';
/** Less time without a position is not worth a sentence. */
const MISSING_MS = 60_000;

/** What ADR-1041 defines, below the distance and the duration of a recording. */
export function StatisticsPanel({
  track,
  duration,
  statistics: { stats, elevation, ground, failed },
}: {
  track: Track;
  /** Milliseconds, pauses left out. */
  duration: number;
  statistics: Statistics;
}) {
  const units = useUnits();
  const splits = useMemo(() => trackSplits(track, unitLength(units)), [track, units]);
  const missing = duration - stats.elapsedTime * 1000;
  const { distance, movingDistance, movingTime } = stats;
  const moving = wholeSeconds(movingTime);
  return (
    <View style={styles.panel}>
      <View style={styles.values}>
        <Value
          label="Moving time"
          shown={formatDuration(moving)}
          spoken={spokenDuration(moving)}
          wide
        />
        <Speed label="Average" metres={distance} seconds={duration / 1000} units={units} />
        <Speed label="Moving" metres={movingDistance} seconds={movingTime} units={units} />
        {elevation && (
          <>
            <Height label="Climb" icon="climb" metres={elevation.gain} units={units} />
            <Height label="Descent" icon="descent" metres={elevation.loss} units={units} />
            <Height label="Lowest" metres={elevation.lowest.elevation} units={units} />
            <Height label="Highest" metres={elevation.highest.elevation} units={units} />
          </>
        )}
      </View>
      {elevation && ground !== 'used' && (
        <Text style={styles.text}>
          An estimate by GPS: climb and descent are often much too high.
        </Text>
      )}
      <Text style={styles.note}>
        Average is the distance over the duration, without pauses. Moving counts only what is faster
        than {formatSpeed(1 / 3.6, units)}.
      </Text>
      {missing >= MISSING_MS && (
        <Text style={styles.note}>
          Without a position for {spokenDuration(missing)}: that is in the duration, but adds no
          distance.
        </Text>
      )}

      <Title>Elevation</Title>
      {failed && <Text style={styles.text}>The elevation could not be calculated.</Text>}
      {elevation === undefined && !failed && <Text style={styles.text}>Calculating…</Text>}
      {elevation === null && <Text style={styles.text}>This recording has no elevation data.</Text>}
      {elevation && (
        <>
          {distance >= SHORTEST_PROFILE ? (
            <ElevationProfile elevation={elevation} length={distance} />
          ) : (
            <Text style={styles.text}>The recording is too short for a profile.</Text>
          )}
          {elevation.partial && (
            <Text style={styles.text}>The elevation is missing for a part of the recording.</Text>
          )}
        </>
      )}
      {ground && <GroundNote ground={ground} known={!!elevation} units={units} />}

      {distance >= unitLength(units) && <Splits splits={splits} units={units} />}
    </View>
  );
}

/** Where the elevations are from, and the credit that the terrain data ask for (ADR-1110). */
function GroundNote({ ground, known, units }: { ground: Ground; known: boolean; units: Units }) {
  const uncounted = (threshold: number) =>
    `Climbs and descents of ${formatHeight(threshold, units)} or less are not counted.`;
  if (ground === 'used') {
    return (
      <Text style={styles.note}>
        Height of the ground under the route, above sea level, from map tiles for this area.{' '}
        {uncounted(TERRAIN_THRESHOLD)} Heights:{' '}
        <Text
          accessibilityRole="link"
          style={styles.link}
          onPress={() => Linking.openURL(TERRAIN_CREDITS)}
        >
          Terrain Tiles
        </Text>
        , with 3DEP, SRTM and GMTED2010 data courtesy of the U.S. Geological Survey, and others.
      </Text>
    );
  }
  return (
    <>
      {ground === 'awaited' && (
        <Text style={styles.text}>
          The heights of the ground are not loaded yet. With a connection they appear here by
          themselves.
        </Text>
      )}
      {known && <Text style={styles.note}>Above sea level. {uncounted(ELEVATION_THRESHOLD)}</Text>}
    </>
  );
}

/** In milliseconds. Sums of fractions end just below a whole second, and formatDuration cuts. */
const wholeSeconds = (seconds: number) => Math.round(seconds) * 1000;

const Title = ({ children }: { children: string }) => (
  <Text accessibilityRole="header" style={styles.title}>
    {children}
  </Text>
);

function Value({
  label,
  shown,
  spoken,
  wide = false,
  icon,
}: {
  label: string;
  shown: string;
  spoken: string;
  wide?: boolean;
  icon?: IconName;
}) {
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={`${label} ${spoken}`}
      style={wide ? styles.wide : styles.half}
    >
      <View style={styles.labelRow}>
        {icon && <Icon name={icon} size={16} colour={colours.gray} />}
        <Text style={styles.label}>{label}</Text>
      </View>
      <Text style={styles.value}>{shown}</Text>
    </View>
  );
}

function Height({
  label,
  metres,
  units,
  icon,
}: {
  label: string;
  metres: number;
  units: Units;
  icon?: IconName;
}) {
  return (
    <Value
      label={label}
      shown={formatHeight(metres, units)}
      spoken={spokenHeight(metres, units)}
      {...(icon && { icon })}
    />
  );
}

function Speed({
  label,
  metres,
  seconds,
  units,
}: {
  label: string;
  metres: number;
  seconds: number;
  units: Units;
}) {
  if (!(metres > 0 && seconds > 0)) {
    return <Value label={label} shown="–" spoken="speed not known" />;
  }
  const speed = metres / seconds;
  const both = (separator: string, ...parts: (string | undefined)[]) =>
    parts.filter((part) => part !== undefined).join(separator);
  return (
    <Value
      label={label}
      shown={both('\n', formatSpeed(speed, units), formatPace(speed, units))}
      spoken={both(', ', spokenSpeed(speed, units), spokenPace(speed, units))}
    />
  );
}

/** Whole kilometres or miles with their moving time, and what is left at the end. */
function Splits({ splits, units }: { splits: readonly Split[]; units: Units }) {
  const [all, setAll] = useState(false);
  const length = unitLength(units);
  // A rest of a few metres would read as 0.00.
  const rows = splits.filter((split) => split.distance >= length / 100);
  const name = unitName(units);
  const capital = name.charAt(0).toUpperCase() + name.slice(1);
  return (
    <>
      <Title>{`Splits per ${name}`}</Title>
      <View>
        <View
          style={styles.row}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          aria-hidden
        >
          <Text style={[styles.cell, styles.label]}>{capital}</Text>
          <Text style={[styles.cell, styles.label]}>Moving time</Text>
          <Text style={[styles.cell, styles.label]}>Moving speed</Text>
        </View>
        {rows.slice(0, all ? undefined : FIRST_SPLITS).map((split, i) => {
          const whole = split.distance === length;
          const speed = split.movingTime > 0 ? split.movingDistance / split.movingTime : undefined;
          const spoken = [
            whole ? `${capital} ${i + 1}` : `Last ${spokenDistance(split.distance, units)}`,
            `moving time ${spokenMinutes(Math.round(split.movingTime))}`,
            speed !== undefined && `moving speed ${spokenSpeed(speed, units)}`,
          ].filter((part) => part !== false);
          return (
            <View
              key={i}
              accessible
              accessibilityRole="text"
              accessibilityLabel={spoken.join(', ')}
              style={[styles.row, styles.line]}
            >
              <Text style={styles.cell}>
                {whole ? i + 1 : formatDistance(split.distance, units)}
              </Text>
              <Text style={styles.cell}>{formatDuration(wholeSeconds(split.movingTime))}</Text>
              <Text style={styles.cell}>
                {speed === undefined ? '–' : formatSpeed(speed, units)}
              </Text>
            </View>
          );
        })}
      </View>
      {!all && rows.length > FIRST_SPLITS && (
        <Button label={`Show all ${rows.length} splits`} onPress={() => setAll(true)} plain />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  panel: { gap: 12 },
  values: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 8 },
  half: { flexGrow: 1, flexBasis: '45%' },
  wide: { flexBasis: '100%' },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  label: { color: colours.gray, fontSize: 14 },
  value: {
    color: colours.nearBlack,
    fontSize: 18,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  note: { color: colours.gray, fontSize: 14 },
  link: { color: colours.link },
  text: { color: colours.nearBlack, fontSize: 15 },
  title: { marginTop: 8, color: colours.nearBlack, fontSize: 18, fontWeight: '600' },
  row: { flexDirection: 'row', gap: 12, paddingVertical: 6 },
  line: { borderTopWidth: 1, borderTopColor: colours.lightContour },
  cell: { flex: 1, color: colours.nearBlack, fontSize: 16, fontVariant: ['tabular-nums'] },
});
