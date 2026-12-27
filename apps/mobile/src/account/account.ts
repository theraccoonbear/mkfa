import { createApi, Failure, type Api, type Provider } from './api';
import { BACKEND } from './backend';
import { openPage, returnAddress } from './browser';
import { challengeOf, newSecret } from './secrets';
import { vault, type Vault } from './vault';

/** What happened last, for the screen to say. */
export type Notice =
  | { readonly kind: 'declined' | 'failed' | 'linked' | 'unlinked'; readonly provider: Provider }
  | { readonly kind: 'identityInUse' | 'alreadyLinked'; readonly provider: Provider }
  | {
      readonly kind:
        | 'ended'
        | 'signedOut'
        | 'signedOutHere'
        | 'signedOutEverywhere'
        | 'deleted'
        | 'lastProvider'
        | 'unreachable'
        | 'refused'
        | 'notStored'
        | 'noBrowser';
    };

export interface AccountState {
  /** Undefined until this device's store has been read. */
  readonly signedIn: boolean | undefined;
  /** What the backend offers, undefined until it has said so. */
  readonly offered: readonly Provider[] | undefined;
  readonly linked: readonly Provider[] | undefined;
  /** Whose page has been opened in the browser. */
  readonly waiting: Provider | undefined;
  /** A request is under way that a second tap must not repeat. */
  readonly busy: boolean;
  readonly notice: Notice | undefined;
}

/** Kept on the device only, until the browser comes back or another attempt takes its place. */
interface Attempt {
  readonly provider: Provider;
  readonly link: boolean;
  readonly state: string;
  readonly verifier: string;
}

export type Account = ReturnType<typeof createAccount>;

export function createAccount({
  api,
  vault,
  open,
  redirect,
}: {
  api: Api;
  vault: Vault;
  /** Shows a page in the user's browser. */
  open: (url: string) => Promise<void>;
  redirect: () => string;
}) {
  let state: AccountState = {
    signedIn: undefined,
    offered: undefined,
    linked: undefined,
    waiting: undefined,
    busy: false,
    notice: undefined,
  };
  const listeners = new Set<() => void>();
  const set = (change: Partial<AccountState>) => {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  };

  /** Forgets a session, unless another one has taken its place meanwhile. */
  async function forget(token: string, notice: Notice): Promise<void> {
    if ((await vault.read('session')) !== token) return;
    await vault.remove('session');
    set({ signedIn: false, linked: undefined, notice });
  }

  /** Errors are dropped here: no text of theirs belongs on the screen or in a log. */
  async function explain(error: unknown, provider?: Provider, token?: string): Promise<void> {
    const reason = error instanceof Failure ? error.reason : 'refused';
    if (reason === 'ended') {
      if (token !== undefined) await forget(token, { kind: 'ended' });
    } else if (reason === 'identityInUse' || reason === 'alreadyLinked') {
      if (provider) set({ notice: { kind: reason, provider } });
    } else set({ notice: { kind: reason } });
  }

  /** What the screen shows, read again. A notice stays, unless there is something worse to say. */
  async function refresh(): Promise<void> {
    const token = await vault.read('session');
    set({ signedIn: token !== undefined });
    try {
      // Each by itself: with a session that has ended the buttons are needed all the more.
      await Promise.all([
        api.offered().then((offered) => set({ offered })),
        token !== undefined &&
          api.linked(token).then(async (linked) => {
            if (token === (await vault.read('session'))) set({ linked });
          }),
      ]);
      if (state.notice?.kind === 'unreachable') set({ notice: undefined });
    } catch (error) {
      await explain(error, undefined, token);
    }
  }

  /** One request at a time that needs the session. */
  async function withSession(request: (token: string) => Promise<void>): Promise<void> {
    if (state.busy) return;
    set({ busy: true, notice: undefined });
    let token: string | undefined;
    try {
      token = await vault.read('session');
      if (token === undefined)
        set({ signedIn: false, linked: undefined, notice: { kind: 'ended' } });
      else await request(token);
    } catch (error) {
      await explain(error, undefined, token);
    } finally {
      set({ busy: false });
    }
  }

  let newest = 0;
  /** Opens the provider's page. An earlier attempt counts no more, wherever it has got to. */
  async function begin(provider: Provider): Promise<void> {
    const mine = ++newest;
    const link = state.signedIn === true;
    set({ waiting: provider, notice: undefined });
    let token: string | undefined;
    let next: 'notStored' | 'noBrowser' | undefined;
    try {
      await vault.remove('attempt');
      if (link) token = await vault.read('session');
      if (link && token === undefined) throw new Failure('ended');
      const attempt: Attempt = {
        provider,
        link,
        state: await newSecret(),
        verifier: await newSecret(),
      };
      const challenge = await challengeOf(attempt.verifier);
      const url = await api.begin(
        { provider, redirect: redirect(), challenge, state: attempt.state },
        token,
      );
      if (mine !== newest) return;
      next = 'notStored';
      await vault.write('attempt', JSON.stringify(attempt));
      if (mine !== newest) return;
      next = 'noBrowser';
      await open(url);
    } catch (error) {
      if (mine !== newest) return;
      set({ waiting: undefined });
      if (next) set({ notice: { kind: next } });
      else if (link && token === undefined) set({ signedIn: false, notice: { kind: 'ended' } });
      else await explain(error, provider, token);
    }
  }

  async function complete(query: string, recognised: () => void): Promise<void> {
    const answer = new URLSearchParams(query);
    const attempt = readAttempt(await vault.read('attempt'));
    if (!attempt || answer.get('state') !== attempt.state) return;
    // A code can be used once, so the attempt is over whatever comes next.
    await vault.remove('attempt');
    recognised();
    const { provider, verifier } = attempt;
    const code = answer.get('code');
    if (!code) {
      const kind = answer.get('error') === 'access_denied' ? 'declined' : 'failed';
      return set({ waiting: undefined, notice: { kind, provider } });
    }
    set({ busy: true, notice: undefined });
    const token = attempt.link ? await vault.read('session') : undefined;
    try {
      if (!attempt.link) {
        const session = await api.signIn({ code, verifier });
        try {
          await vault.write('session', session);
        } catch {
          await api.signOut(session).catch(() => undefined);
          return set({ notice: { kind: 'notStored' } });
        }
      } else if (token === undefined) return set({ signedIn: false, notice: { kind: 'ended' } });
      else {
        await api.link(token, { code, verifier });
        set({ notice: { kind: 'linked', provider } });
      }
      await refresh();
    } catch (error) {
      if (error instanceof Failure && error.reason === 'refused') {
        set({ notice: { kind: 'failed', provider } });
      } else await explain(error, provider, token);
    } finally {
      set({ waiting: undefined, busy: false });
    }
  }

  let returns = Promise.resolve();
  return {
    state: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** For the screen when it opens. */
    refresh,
    /** For the screen when it closes: a notice is not news the next time. */
    leave: () => set({ notice: undefined }),
    /** Signs in, or links a further provider when signed in. */
    begin,
    /**
     * Takes the query of a return from the browser. `recognised` is called if it belongs to the
     * attempt under way; any other is ignored. In turn, because Android can report one twice.
     */
    finish: (query: string, recognised: () => void) =>
      (returns = returns.then(() => complete(query, recognised)).catch(() => undefined)),

    unlink: (provider: Provider) =>
      withSession(async (token) => {
        await api.unlink(token, provider);
        set({ notice: { kind: 'unlinked', provider } });
        await refresh();
      }),
    /** On this device in any case, also without a connection. */
    signOut: () =>
      withSession(async (token) => {
        await forget(token, { kind: 'signedOut' });
        await api.signOut(token).catch((error: unknown) => {
          // Ended already: that is what was wanted.
          if (error instanceof Failure && error.reason === 'ended') return;
          set({ notice: { kind: 'signedOutHere' } });
        });
      }),
    signOutEverywhere: () =>
      withSession(async (token) => {
        await api.signOutEverywhere(token);
        await forget(token, { kind: 'signedOutEverywhere' });
      }),
    deleteAccount: () =>
      withSession(async (token) => {
        await api.deleteAccount(token);
        await forget(token, { kind: 'deleted' });
      }),
  };
}

function readAttempt(stored: string | undefined): Attempt | undefined {
  try {
    return stored === undefined ? undefined : (JSON.parse(stored) as Attempt);
  } catch {
    return undefined;
  }
}

/** Undefined in a build without a backend, which then shows nothing about signing in. */
export const account: Account | undefined =
  BACKEND === undefined
    ? undefined
    : createAccount({ api: createApi(BACKEND), vault, open: openPage, redirect: returnAddress });
