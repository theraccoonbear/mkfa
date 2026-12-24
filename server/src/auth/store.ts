import type { Sql, TransactionSql } from 'postgres';
import { deleteRecordings } from '../recordings/store.ts';
import type { ProviderId } from './config.ts';
import type { Attempt } from './providers.ts';
import { hash, matchesChallenge, newSecret } from './secrets.ts';

/** Time to sign in at the provider, and for the app to collect the result. */
const FLOW_MINUTES = 10;
const COLLECT_MINUTES = 2;
/** A session ends after this long without use, and after the second number in any case. */
const IDLE_DAYS = 90;
const LONGEST_DAYS = 365;

export interface NewFlow {
  readonly provider: ProviderId;
  readonly redirectUri: string;
  readonly state: string;
  readonly challenge: string;
  readonly linkTo: string | undefined;
}

export interface ReturnedFlow {
  readonly redirectUri: string;
  readonly appState: string;
  readonly attempt: Attempt;
  /** The secret with which the app collects the result. */
  readonly code: string;
}

export type LinkResult = 'linked' | 'identity_in_use' | 'provider_already_linked';
export type UnlinkResult = 'unlinked' | 'not_linked' | 'last_provider';

/** Accounts, sessions and sign-in attempts. All secrets are stored as hashes, except those we send to the provider. */
export class AuthStore {
  readonly #sql: Sql;

  constructor(sql: Sql) {
    this.#sql = sql;
  }

  /** Returns the secret that opens the flow in a browser. */
  async createFlow({ provider, redirectUri, state, challenge, linkTo }: NewFlow): Promise<string> {
    const ticket = newSecret();
    await this.#sql`delete from sign_in_flows where expires_at <= now()`;
    await this.#sql`
      insert into sign_in_flows
        (key_hash, provider, redirect_uri, app_state, app_challenge, account_id, expires_at)
      values (${hash(ticket)}, ${provider}, ${redirectUri}, ${state}, ${challenge},
        ${linkTo ?? null}, now() + make_interval(mins => ${FLOW_MINUTES}))`;
    return ticket;
  }

  /** Binds the flow to one browser, which gets `browser` as a cookie. */
  async openFlow(ticket: string) {
    const attempt = { state: newSecret(), nonce: newSecret(), verifier: newSecret() };
    const browser = newSecret();
    const [flow] = await this.#sql<{ provider: ProviderId }[]>`
      update sign_in_flows set step = 'at_provider', key_hash = ${hash(attempt.state)},
        browser_hash = ${hash(browser)}, nonce = ${attempt.nonce}, code_verifier = ${attempt.verifier}
      where key_hash = ${hash(ticket)} and step = 'created' and expires_at > now()
      returning provider`;
    return flow && { provider: flow.provider, attempt, browser };
  }

  /** Uses up the state, before anything is sent to the provider. */
  async returnFlow(
    provider: ProviderId,
    state: string,
    browser: string,
  ): Promise<ReturnedFlow | undefined> {
    const code = newSecret();
    const [flow] = await this.#sql<
      { redirect_uri: string; app_state: string; nonce: string; code_verifier: string }[]
    >`
      update sign_in_flows set step = 'exchanging', key_hash = ${hash(code)}
      where key_hash = ${hash(state)} and step = 'at_provider' and expires_at > now()
        and provider = ${provider} and browser_hash = ${hash(browser)}
      returning redirect_uri, app_state, nonce, code_verifier`;
    return (
      flow && {
        redirectUri: flow.redirect_uri,
        appState: flow.app_state,
        attempt: { state, nonce: flow.nonce, verifier: flow.code_verifier },
        code,
      }
    );
  }

  async identifyFlow(code: string, subject: string): Promise<void> {
    await this.#sql`
      update sign_in_flows set step = 'returned', subject = ${subject}, nonce = null,
        code_verifier = null, expires_at = now() + make_interval(mins => ${COLLECT_MINUTES})
      where key_hash = ${hash(code)} and step = 'exchanging'`;
  }

  async dropFlow(code: string): Promise<void> {
    await this.#sql`delete from sign_in_flows where key_hash = ${hash(code)}`;
  }

  /** Uses up the code even when the verifier is wrong. */
  async #collect(code: string, verifier: string) {
    const [flow] = await this.#sql<
      { provider: ProviderId; subject: string; app_challenge: string; account_id: string | null }[]
    >`
      delete from sign_in_flows
      where key_hash = ${hash(code)} and step = 'returned' and expires_at > now()
      returning provider, subject, app_challenge, account_id`;
    return flow && matchesChallenge(verifier, flow.app_challenge) ? flow : undefined;
  }

  /** Returns the token of a new session, for a new account if the identity is new. */
  async signIn(code: string, verifier: string): Promise<string | undefined> {
    const flow = await this.#collect(code, verifier);
    if (!flow || flow.account_id !== null) return undefined;
    const { provider, subject } = flow;
    const token = newSecret();
    await this.#sql`delete from sessions where expires_at <= now()`;
    await this.#sql.begin(async (tx) => {
      await lockIdentity(tx, provider, subject);
      // locked, so that a deletion at the same time comes before or after all of this
      let [account] = await tx<{ id: string }[]>`
        select a.id from accounts a join identities i on i.account_id = a.id
        where i.provider = ${provider} and i.subject = ${subject}
        for key share of a`;
      if (!account) {
        [account] = await tx<{ id: string }[]>`insert into accounts default values returning id`;
        await tx`
          insert into identities (provider, subject, account_id)
          values (${provider}, ${subject}, ${account?.id ?? null})`;
      }
      await tx`
        insert into sessions (token_hash, account_id, expires_at)
        values (${hash(token)}, ${account?.id ?? null}, now() + make_interval(days => ${IDLE_DAYS}))`;
    });
    return token;
  }

  /** Links the identity, if the flow was begun by this same account. */
  async link(account: string, code: string, verifier: string): Promise<LinkResult | undefined> {
    const flow = await this.#collect(code, verifier);
    if (!flow || flow.account_id !== account) return undefined;
    const { provider, subject } = flow;
    return this.#sql.begin(async (tx): Promise<LinkResult> => {
      await lockIdentity(tx, provider, subject);
      await tx`select from accounts where id = ${account} for update`;
      const [owner] = await tx<{ account_id: string }[]>`
        select account_id from identities where provider = ${provider} and subject = ${subject}`;
      if (owner) return owner.account_id === account ? 'linked' : 'identity_in_use';
      const added = await tx`
        insert into identities (provider, subject, account_id)
        values (${provider}, ${subject}, ${account})
        on conflict (account_id, provider) do nothing returning provider`;
      return added.length > 0 ? 'linked' : 'provider_already_linked';
    });
  }

  async unlink(account: string, provider: ProviderId): Promise<UnlinkResult> {
    return this.#sql.begin(async (tx): Promise<UnlinkResult> => {
      // two unlinks at once must not both see the other's provider
      await tx`select from accounts where id = ${account} for update`;
      const linked = await tx<{ provider: string }[]>`
        select provider from identities where account_id = ${account}`;
      if (!linked.some((identity) => identity.provider === provider)) return 'not_linked';
      if (linked.length === 1) return 'last_provider';
      await tx`delete from identities where account_id = ${account} and provider = ${provider}`;
      return 'unlinked';
    });
  }

  async linkedProviders(account: string): Promise<ProviderId[]> {
    const rows = await this.#sql<{ provider: ProviderId }[]>`
      select provider from identities where account_id = ${account} order by provider`;
    return rows.map(({ provider }) => provider);
  }

  /** The account of a session, whose expiry moves on at most once a day. */
  async accountOf(token: string): Promise<string | undefined> {
    const [session] = await this.#sql<{ account_id: string; renew: boolean }[]>`
      select account_id, expires_at < least(
        now() + make_interval(days => ${IDLE_DAYS - 1}),
        created_at + make_interval(days => ${LONGEST_DAYS})) as renew
      from sessions where token_hash = ${hash(token)} and expires_at > now()`;
    if (session?.renew) {
      await this.#sql`
        update sessions set expires_at = least(
          now() + make_interval(days => ${IDLE_DAYS}),
          created_at + make_interval(days => ${LONGEST_DAYS}))
        where token_hash = ${hash(token)}`;
    }
    return session?.account_id;
  }

  async signOut(token: string): Promise<void> {
    await this.#sql`delete from sessions where token_hash = ${hash(token)}`;
  }

  async signOutEverywhere(account: string): Promise<void> {
    await this.#sql`delete from sessions where account_id = ${account}`;
  }

  /** The foreign keys remove everything that refers to the account. */
  async deleteAccount(account: string): Promise<void> {
    await this.#sql.begin(async (tx) => {
      await tx`select from accounts where id = ${account} for update`;
      await deleteRecordings(tx, account);
      await tx`delete from accounts where id = ${account}`;
    });
  }
}

/** Taken before any row lock: an identity that does not exist yet has no row to lock. */
async function lockIdentity(tx: TransactionSql, provider: string, subject: string): Promise<void> {
  await tx`select pg_advisory_xact_lock(hashtextextended(${`${provider} ${subject}`}, 0))`;
}
