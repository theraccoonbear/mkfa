/** The requests of ADR-1014. */

export const PROVIDERS = ['google', 'facebook', 'github'] as const;
export type Provider = (typeof PROVIDERS)[number];

/** Why a request did not do what it was for. The backend's answer is not passed on. */
export class Failure extends Error {
  readonly reason: Reason;
  constructor(reason: Reason) {
    super(reason);
    this.reason = reason;
  }
}
export type Reason =
  | 'unreachable'
  /** The session has ended. */
  | 'ended'
  | 'identityInUse'
  | 'alreadyLinked'
  | 'lastProvider'
  | 'refused';

const TIMEOUT_MS = 15_000;
const CONFLICTS: Record<string, Reason> = {
  identity_in_use: 'identityInUse',
  provider_already_linked: 'alreadyLinked',
  last_provider: 'lastProvider',
};

export interface NewFlow {
  readonly provider: Provider;
  readonly redirect: string;
  readonly challenge: string;
  readonly state: string;
}

export interface Proof {
  readonly code: string;
  readonly verifier: string;
}

export type Api = ReturnType<typeof createApi>;

export function createApi(backend: string) {
  async function call(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    { token, body }: { token?: string | undefined; body?: object } = {},
  ): Promise<unknown> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(`${backend}/auth${path}`, {
        method,
        headers: {
          ...(token !== undefined && { authorization: `Bearer ${token}` }),
          ...(body && { 'content-type': 'application/json' }),
        },
        ...(body && { body: JSON.stringify(body) }),
        // The session is in the header; the cookie of a sign-in is not for these requests.
        credentials: 'omit',
        signal: abort.signal,
      });
      if (response.status === 204) return undefined;
      const answer: unknown = await response.json().catch(() => undefined);
      if (response.ok) return answer;
      if (response.status === 401) throw new Failure('ended');
      if (response.status === 409)
        throw new Failure(CONFLICTS[text(answer, 'reason')] ?? 'refused');
      throw new Failure('refused');
    } catch (error) {
      throw error instanceof Failure ? error : new Failure('unreachable');
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    offered: async () => providersIn(await call('GET', '/providers')),
    linked: async (token: string) => providersIn(await call('GET', '/account', { token })),

    /** Returns the address that the browser has to open. With a session it begins linking. */
    async begin({ provider, redirect, challenge, state }: NewFlow, token?: string) {
      const answer = await call('POST', '/flows', {
        token,
        body: {
          provider,
          redirect_uri: redirect,
          code_challenge: challenge,
          state,
          ...(token !== undefined && { link: true }),
        },
      });
      return needed(answer, 'url');
    },

    /** Returns the token of the new session. */
    async signIn({ code, verifier }: Proof) {
      const body = { code, code_verifier: verifier };
      return needed(await call('POST', '/sessions', { body }), 'token');
    },
    async link(token: string, { code, verifier }: Proof) {
      await call('POST', '/account/providers', { token, body: { code, code_verifier: verifier } });
    },
    async unlink(token: string, provider: Provider) {
      await call('DELETE', `/account/providers/${provider}`, { token });
    },
    async signOut(token: string) {
      await call('DELETE', '/session', { token });
    },
    async signOutEverywhere(token: string) {
      await call('DELETE', '/sessions', { token });
    },
    async deleteAccount(token: string) {
      await call('DELETE', '/account', { token });
    },
  };
}

function text(answer: unknown, field: string): string {
  const value = (answer as Record<string, unknown> | undefined)?.[field];
  return typeof value === 'string' ? value : '';
}

function needed(answer: unknown, field: string): string {
  const value = text(answer, field);
  if (!value) throw new Failure('refused');
  return value;
}

/** Those this version of the app knows, in its own order. */
function providersIn(answer: unknown): Provider[] {
  const given = (answer as { providers?: unknown } | undefined)?.providers;
  if (!Array.isArray(given)) throw new Failure('refused');
  return PROVIDERS.filter((provider) => given.includes(provider));
}
