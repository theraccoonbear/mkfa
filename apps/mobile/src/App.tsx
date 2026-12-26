import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, StatusBar, StyleSheet, View, type ViewStyle } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { recorder } from '../modules/recorder';
import { account } from './account/account';
import { AccountScreen } from './account/AccountScreen';
import { useReturn } from './account/browser';
import { follow } from './follow/followed';
import { pickFile, removeOldExports } from './gpx/files';
import { ImportScreen } from './gpx/ImportScreen';
import type { GpxFile } from './gpx/limits';
import { useIncomingFile } from './gpx/useIncomingFile';
import { examples } from './history/examples';
import { RecordingScreen } from './history/RecordingScreen';
import { RecordingsScreen } from './history/RecordingsScreen';
import { MapScreen } from './land/MapScreen';
import { HOME, lineage, parentOf, pathOf, type Screen } from './navigation';
import { RecordScreen } from './record/RecordScreen';
import { useNavigation } from './useNavigation';

export function App() {
  const { screen, open, replace, back } = useNavigation();
  const [incoming, setIncoming] = useState<{ readonly number: number; readonly file: GpxFile }>();
  const source = recorder.available ? recorder : examples;

  const openGpx = useCallback(
    (file: GpxFile) => {
      setIncoming((before) => ({ number: (before?.number ?? 0) + 1, file }));
      open({ name: 'import' });
    },
    [open],
  );
  useIncomingFile(openGpx);
  const openAccount = () => open({ name: 'account' });
  useReturn(account && ((query) => void account?.finish(query, openAccount)));
  const ready = useUnfinished(screen, open);
  useEffect(removeOldExports, []);
  const choose = () =>
    pickFile().then(
      (file) => file && openGpx(file),
      // The error is dropped: it can name the file.
      () => openGpx({ read: () => Promise.reject(new Error('not picked')) }),
    );

  const show = (layer: Screen, covered: boolean) => {
    switch (layer.name) {
      case 'map':
        return (
          <MapScreen
            openRecord={recorder.available ? () => open({ name: 'record' }) : undefined}
            openRecordings={() => open({ name: 'recordings' })}
          />
        );
      case 'record':
        return (
          <RecordScreen
            openRecordings={() => open({ name: 'recordings' })}
            openMap={parentOf(layer) && back}
          />
        );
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
            openFile={() => void choose()}
            openAccount={account && openAccount}
            openRecorder={
              parentOf(layer)?.name === 'record' ? back : () => open({ name: 'record' })
            }
            back={back}
          />
        );
      case 'recording':
        return (
          <RecordingScreen
            source={source}
            id={layer.id}
            follow={
              recorder.available
                ? (recording) => {
                    follow(recording);
                    open({ name: 'record' });
                  }
                : undefined
            }
            back={back}
          />
        );
      case 'examples':
        return (
          <RecordingsScreen
            source={examples}
            covered={covered}
            open={(id) => open({ name: 'example', id })}
            back={back}
          />
        );
      case 'account':
        return account && <AccountScreen account={account} back={back} />;
      case 'example':
        return <RecordingScreen source={examples} id={layer.id} back={back} />;
      case 'import':
        return (
          <ImportScreen
            key={incoming?.number}
            file={incoming?.file}
            source={source}
            added={([id, ...more]) =>
              replace(
                id === undefined || more.length > 0
                  ? { name: 'recordings' }
                  : { name: 'recording', id },
              )
            }
            back={back}
          />
        );
    }
  };

  if (!ready) return null;
  // A recorder that is the first screen stays under the others, so that going back to it
  // never waits for the fixes to be read again. Without one there is nothing to keep.
  const layers = lineage(screen).filter(
    ({ name }) =>
      name === screen.name || (name !== 'map' && (name !== 'record' || recorder.available)),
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

/**
 * Android can end the app while a recording runs, so the app then opens on the recorder, which
 * also says when it was interrupted (ADR-1005). False until that is known.
 */
function useUnfinished(screen: Screen, open: (screen: Screen) => void): boolean {
  const [ready, setReady] = useState(Platform.OS !== 'android' || !recorder.available);
  const shown = useRef(screen);
  shown.current = screen;
  useEffect(() => {
    if (ready) return;
    recorder
      .state()
      .then(({ status }) => {
        // A file may have been opened meanwhile.
        if (status !== 'idle' && shown.current.name === HOME.name) open({ name: 'record' });
      })
      // The recorder says itself that it does not answer.
      .catch(() => undefined)
      .finally(() => setReady(true));
  }, [ready, open]);
  return ready;
}

const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFill, backgroundColor: 'white' },
  // Takes it from the keyboard and screen readers too. React Native has no such style.
  covered: Platform.select({ web: { visibility: 'hidden' } as ViewStyle, default: {} }),
});
