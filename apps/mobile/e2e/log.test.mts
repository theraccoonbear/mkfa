import { expect, test } from 'vitest';
import { hasPosition } from './log.mts';

test.each([
  'ReactNativeJS: 43.418012, -89.745',
  'ReactNativeJS: {"lat":43.41801,"lon":-89.74500}',
  'LocationManager: Location[gps 43.418012,-89.745001 hAcc=5.0]',
  'lon=89.74500',
])('a position is found: %s', (line) => expect(hasPosition(line)).toBe(true));

// Both from runs of CI (#66).
test.each([
  '12-25 05:28:43.426  3572  3720 E chromium: [1225/052843.426275:ERROR:variations_seed_loader.cc(39)] Seed missing signature.',
  '[1225/155843.492323:ERROR:variations_seed_loader.cc(39)] Seed missing signature.',
])('a time of Chromium is not a position: %s', (line) => expect(hasPosition(line)).toBe(false));
