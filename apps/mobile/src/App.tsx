import { StatusBar } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { RouteScreen } from './RouteScreen';
import { syntheticRoute } from './syntheticRoute';

export function App() {
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" />
      <RouteScreen route={syntheticRoute} />
    </SafeAreaProvider>
  );
}
