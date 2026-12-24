import { StatusBar } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { RecordScreen } from './record/RecordScreen';

export function App() {
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" />
      <RecordScreen />
    </SafeAreaProvider>
  );
}
