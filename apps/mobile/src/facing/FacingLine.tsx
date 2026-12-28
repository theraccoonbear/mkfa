import { compassPoint } from '@mkfa/core';
import { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { colours } from '../colours';
import { useFacingNow, type FacingStore } from './useFacing';

/** How long the compass has to be unreliable before that is said. */
const PATIENCE_MS = 3000;

const HINT =
  'Compass not reliable. Move the phone in a figure of eight, away from metal and magnets.';

/** The direction in words, or why there is none. Not announced: it changes with every turn. */
export function FacingLine({ store }: { store: FacingStore }) {
  const facing = useFacingNow(store);
  const unreliable = facing?.state === 'unreliable';
  const [hint, setHint] = useState(false);
  useEffect(() => {
    if (!unreliable) return;
    const timer = setTimeout(() => setHint(true), PATIENCE_MS);
    return () => {
      clearTimeout(timer);
      setHint(false);
    };
  }, [unreliable]);
  if (hint) return <Text style={styles.line}>{HINT}</Text>;
  if (facing?.state !== 'known') return null;
  return <Text style={styles.line}>Facing {compassPoint(facing.bearing)}</Text>;
}

const styles = StyleSheet.create({ line: { color: colours.nearBlack, fontSize: 15 } });
