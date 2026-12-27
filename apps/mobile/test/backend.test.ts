import { Platform } from 'react-native';

const load = (os: typeof Platform.OS, setting: string | undefined) => {
  if (setting === undefined) delete process.env.EXPO_PUBLIC_MKFA_BACKEND;
  else process.env.EXPO_PUBLIC_MKFA_BACKEND = setting;
  jest.resetModules();
  jest.replaceProperty(
    jest.requireActual<typeof import('react-native')>('react-native').Platform,
    'OS',
    os,
  );
  const { BACKEND } =
    jest.requireActual<typeof import('../src/account/backend')>('../src/account/backend');
  const { account } =
    jest.requireActual<typeof import('../src/account/account')>('../src/account/account');
  const { screenAt } = jest.requireActual<typeof import('../src/navigation')>('../src/navigation');
  return { BACKEND, offered: account !== undefined, screen: screenAt('account').name };
};

afterEach(() => {
  delete process.env.EXPO_PUBLIC_MKFA_BACKEND;
  jest.restoreAllMocks();
});

test.each([undefined, ''])('without a backend there is nothing to sign in to: %p', (setting) => {
  expect(load('android', setting)).toEqual({ BACKEND: undefined, offered: false, screen: 'map' });
});

test('with one there is an account screen, but not on iOS', () => {
  const backend = 'https://api.example.org';
  expect(load('android', backend)).toEqual({ BACKEND: backend, offered: true, screen: 'account' });
  expect(load('ios', backend)).toEqual({ BACKEND: undefined, offered: false, screen: 'record' });
});

test('GitHub Pages, where previews share the origin, never has one', () => {
  process.env.EXPO_PUBLIC_MKFA_BACKEND = 'https://api.example.org';
  const at = (hostname: string) => {
    jest.resetModules();
    Object.assign(globalThis, { window: { location: { hostname } } });
    return jest.requireActual<typeof import('../src/account/backend.web')>(
      '../src/account/backend.web',
    ).BACKEND;
  };
  const { window } = globalThis;
  try {
    expect(at('theraccoonbear.github.io')).toBeUndefined();
    expect(at('mkfa.example.org')).toBe('https://api.example.org');
  } finally {
    Object.assign(globalThis, { window });
  }
});
