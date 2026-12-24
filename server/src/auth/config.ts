import { SafeError } from '../log.ts';

export const PROVIDERS = ['google', 'facebook', 'github'] as const;
export type ProviderId = (typeof PROVIDERS)[number];

export interface ProviderKeys {
  readonly id: string;
  readonly secret: string;
}

export interface AuthConfig {
  /** Origin at which browsers and providers reach the server. */
  readonly baseUrl: string;
  /** Where a sign-in may return to, compared character by character. */
  readonly redirects: readonly string[];
  /** Only the providers that are offered. */
  readonly keys: ReadonlyMap<ProviderId, ProviderKeys>;
}

export const NO_SIGN_IN: AuthConfig = { baseUrl: '', redirects: [], keys: new Map() };

/** A provider is offered when it has keys; the addresses are needed once one is. */
export function readAuthConfig(env: Record<string, string | undefined>): AuthConfig {
  const keys = new Map<ProviderId, ProviderKeys>();
  for (const provider of PROVIDERS) {
    const name = provider.toUpperCase();
    const { [`${name}_CLIENT_ID`]: id, [`${name}_CLIENT_SECRET`]: secret } = env;
    if (!id !== !secret) {
      throw new SafeError(`set both ${name}_CLIENT_ID and ${name}_CLIENT_SECRET, or neither`);
    }
    if (id && secret) keys.set(provider, { id, secret });
  }
  if (keys.size === 0) return NO_SIGN_IN;

  const baseUrl = env.AUTH_BASE_URL ?? '';
  if (!isWebUrl(baseUrl) || new URL(baseUrl).origin !== baseUrl) {
    throw new SafeError('AUTH_BASE_URL is not an https origin such as https://api.example.org');
  }
  const redirects = (env.AUTH_REDIRECTS ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (redirects.length === 0 || !redirects.every(isRedirect)) {
    throw new SafeError('AUTH_REDIRECTS is not a list of https URLs and reverse-domain app URLs');
  }
  return { baseUrl, redirects, keys };
}

/** Plain http only on this machine, for development. */
function isWebUrl(value: string): boolean {
  const url = URL.parse(value);
  if (!url || url.username || url.password) return false;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  return url.protocol === 'https:' || (url.protocol === 'http:' && local);
}

/** An app's own scheme has to be a reversed domain name (RFC 8252, section 7.1). */
function isRedirect(value: string): boolean {
  // the answer is appended as the query
  if (/[?#*\s\\]/.test(value)) return false;
  return isWebUrl(value) || /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+:\/[^@]+$/.test(value);
}
