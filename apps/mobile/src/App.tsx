import { Platform, StatusBar, StyleSheet, View, type ViewStyle } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { recorder } from '../modules/recorder';
import { examples } from './history/examples';
import { RecordingScreen } from './history/RecordingScreen';
import { RecordingsScreen } from './history/RecordingsScreen';
import { HOME, lineage, pathOf, type Screen } from './navigation';
import { RecordScreen } from './record/RecordScreen';
import { useNavigation } from './useNavigation';

export function App() {
  const { screen, open, back } = useNavigation();
  const source = recorder.available ? recorder : examples;

  const show = (layer: Screen, covered: boolean) => {
    switch (layer.name) {
      case 'record':
        return <RecordScreen openRecordings={() => open({ name: 'recordings' })} />;
      case 'recordings':
        return (
          <RecordingsScreen
            source={source}
            covered={covered}
            open={(id) => open({ name: 'recording', id })}
            openExamples={
              Platform.OS === 'web' && recorder.available
                ? () => open({ name: 'examples' })
                : undefined
            }
            back={back}
          />
        );
      case 'recording':
        return <RecordingScreen source={source} id={layer.id} back={back} />;
      case 'examples':
        return (
          <RecordingsScreen
            source={examples}
            covered={covered}
            open={(id) => open({ name: 'example', id })}
            back={back}
          />
        );
      case 'example':
        return <RecordingScreen source={examples} id={layer.id} back={back} />;
    }
  };

  // The recorder stays under the other screens, so that going back to it never
  // waits for the fixes to be read again. Without one there is nothing to keep.
  const layers = lineage(screen).filter(
    (layer) => layer.name === screen.name || layer.name !== HOME.name || recorder.available,
  );
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" />
      {layers.map((layer) => {
        const covered = layer.name !== screen.name;
        return (
          <View
            key={pathOf(layer)}
            style={[styles.layer, covered && styles.covered]}
            pointerEvents={covered ? 'none' : 'auto'}
            accessibilityElementsHidden={covered}
            importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
          >
            {show(layer, covered)}
          </View>
        );
      })}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFill, backgroundColor: 'white' },
  // Takes it from the keyboard and screen readers too. React Native has no such style.
  covered: Platform.select({ web: { visibility: 'hidden' } as ViewStyle, default: {} }),
});
