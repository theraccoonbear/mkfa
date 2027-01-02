import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { Button } from '../Button';
import { colours } from '../colours';

export const MAX_NAME = 300;

/** Asks for the name of a list. Equal names are refused: an export finds its list by the name. */
export function ListNameField({
  action,
  initial = '',
  taken,
  submit,
  cancel,
}: {
  action: string;
  initial?: string;
  /** The names of the other lists. */
  taken: readonly string[];
  submit: (name: string) => Promise<void>;
  cancel: () => void;
}) {
  const [text, setText] = useState(initial);
  const [fault, setFault] = useState<string>();
  const confirm = async () => {
    const name = text.trim();
    if (name === '') return setFault('Type a name first.');
    if (taken.includes(name)) return setFault('There is a list with this name already.');
    // The error is dropped: it can have the name.
    await submit(name).catch(() => setFault('That did not work. Is the storage full?'));
  };
  return (
    <View style={styles.field}>
      <NameInput label="Name of the list" value={text} change={setText} submit={confirm} focus />
      <View role="status" accessibilityLiveRegion="polite">
        {fault !== undefined && <Text style={styles.text}>{fault}</Text>}
      </View>
      <View style={styles.buttons}>
        <Button label={action} onPress={confirm} />
        <Button label="Cancel" onPress={cancel} plain />
      </View>
    </View>
  );
}

export function NameInput({
  label,
  value,
  change,
  submit,
  leave,
  focus = false,
}: {
  label: string;
  value: string;
  change: (text: string) => void;
  submit?: () => void;
  leave?: () => void;
  focus?: boolean;
}) {
  return (
    <TextInput
      accessibilityLabel={label}
      placeholder={label}
      placeholderTextColor={colours.gray}
      value={value}
      onChangeText={change}
      onSubmitEditing={submit}
      onEndEditing={leave}
      autoFocus={focus}
      maxLength={MAX_NAME}
      autoCorrect={false}
      style={styles.input}
    />
  );
}

const styles = StyleSheet.create({
  field: { gap: 12 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  text: { color: colours.nearBlack, fontSize: 16 },
  input: {
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colours.gray,
    color: colours.nearBlack,
    fontSize: 16,
  },
});
