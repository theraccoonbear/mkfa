/** The backend of the build for the emulator (Makefile), and where the providers ask the user. */
export const BACKEND_HOST = 'backend.mkfa.test';
export const PROVIDER_HOSTS = ['accounts.google.com', 'www.facebook.com', 'github.com'];
export const SIGN_IN_HOSTS = [BACKEND_HOST, ...PROVIDER_HOSTS];
