import { StyleSheet, Text, View } from 'react-native';
import { Button } from '../Button';
import { colours } from '../colours';
import { undoLast, useCorrected } from './corrections';
import type { SavedPlaces } from './store';

/** What was corrected last, and the way back. */
export function CorrectionNotice({ store }: { store: SavedPlaces }) {
  const { said, undo } = useCorrected();
  return (
    <>
      <View role="status" accessibilityLiveRegion="polite">
        {said !== undefined && <Text style={styles.text}>{said}</Text>}
      </View>
      {said !== undefined && undo && (
        <View style={styles.undo}>
          <Button label="Undo the correction" onPress={() => undoLast(store)} plain />
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  text: { paddingHorizontal: 16, paddingVertical: 8, color: colours.nearBlack, fontSize: 16 },
  undo: { flexDirection: 'row', paddingHorizontal: 16, paddingBottom: 8 },
});
