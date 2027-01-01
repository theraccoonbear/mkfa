import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '../Button';
import { colours } from '../colours';

/** A button that asks before it deletes. */
export function DeletePanel({
  label,
  question,
  remove,
}: {
  label: string;
  question: string;
  remove: () => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);
  const confirmed = async () => {
    setAsking(false);
    // The error is dropped: nothing about a list belongs in a log.
    await remove().catch(() => setFailed(true));
  };
  return (
    <View style={styles.panel}>
      <View role="status" accessibilityLiveRegion="polite">
        {asking && <Text style={styles.text}>{question}</Text>}
        {failed && <Text style={styles.text}>It could not be deleted.</Text>}
      </View>
      <View style={styles.buttons}>
        {asking ? (
          <>
            <Button label="Delete" icon="delete" onPress={confirmed} />
            <Button label="Keep" onPress={() => setAsking(false)} plain />
          </>
        ) : (
          <Button label={label} icon="delete" onPress={() => setAsking(true)} plain />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: 12, padding: 16 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  text: { color: colours.nearBlack, fontSize: 16 },
});
