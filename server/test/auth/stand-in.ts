import { createHash, generateKeyPairSync, randomUUID, sign, type KeyObject } from 'node:crypto';

// Stands in for the sign-in servers of Google, Facebook and GitHub. It answers
// at their real addresses and is as strict as their documentation says, so it
// needs no setting in the server. Node only: the stack test runs it from the
// bare node image.

type Claims = Record<string, unknown>;
type ProviderId = 'google' | 'facebook' | 'github';

export const CLIENTS = {
  google: { id: 'google-client', secret: 'GOOGLE-SECRET' },
  facebook: { id: 'facebook-client', secret: 'FACEBOOK-SECRET' },
  github: { id: 'github-client', secret: 'GITHUB-SECRET' },
};

const HOSTS: Record<
  ProviderId,
  { authorize: string; token: string; issuer: string; iss: boolean }
> = {
  google: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    issuer: 'https://accounts.google.com',
    iss: true,
  },
  facebook: {
    authorize: 'https://www.facebook.com/v27.0/dialog/oauth',
    token: 'https://graph.facebook.com/v27.0/oauth/access_token',
    issuer: 'https://www.facebook.com',
    iss: false,
  },
  github: {
    authorize: 'https://github.com/login/oauth/authorize',
    token: 'https://github.com/login/oauth/access_token',
    issuer: 'https://github.com/login/oauth',
    iss: true,
  },
};
const KEYS = [
  'https://www.googleapis.com/oauth2/v3/certs',
  'https://www.facebook.com/.well-known/oauth/openid/jwks/',
];

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const newKey = () => generateKeyPairSync('rsa', { modulusLength: 2048 });
/** One for all: the server caches the public keys it has fetched. */
const KEY = newKey();

export class StandIn {
  /** The user who is signed in at the provider; GitHub's ids are numbers. */
  user = '9007199254740001';
  /** Set to change what the next answers contain. */
  claims: (claims: Claims) => Claims = (claims) => claims;
  header: Claims = {};
  signWith: KeyObject | undefined;
  authorizeError: string | undefined;
  readonly requests: string[] = [];

  readonly #codes = new Map<
    string,
    { provider: ProviderId; asked: URLSearchParams; user: string }
  >();
  readonly #tokens = new Map<string, string>();

  static otherKey = (): KeyObject => newKey().privateKey;

  async handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const address = url.origin + url.pathname;
    this.requests.push(`${request.method} ${address}`);
    for (const provider of ['google', 'facebook', 'github'] as const) {
      if (address === HOSTS[provider].authorize) return this.#authorize(provider, url.searchParams);
      if (address === HOSTS[provider].token && request.method === 'POST') {
        return this.#token(provider, new URLSearchParams(await request.text()));
      }
    }
    if (KEYS.includes(address)) {
      const jwk = KEY.publicKey.export({ format: 'jwk' });
      return Response.json({ keys: [{ ...jwk, kid: 'stand-in', alg: 'RS256', use: 'sig' }] });
    }
    if (address === 'https://api.github.com/user') {
      const [, token = ''] = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '') ?? [];
      const user = this.#tokens.get(token);
      if (!user || !request.headers.get('user-agent')) return new Response(null, { status: 401 });
      return Response.json(
        this.claims({ id: Number(user), login: 'NAME', name: 'NAME', email: null }),
      );
    }
    return new Response(null, { status: 404 });
  }

  /** The user agrees at once. */
  #authorize(provider: ProviderId, asked: URLSearchParams): Response {
    const openid = asked.get('scope')?.split(' ').includes('openid') ?? false;
    const valid =
      asked.get('client_id') === CLIENTS[provider].id &&
      asked.get('response_type') === 'code' &&
      asked.get('code_challenge_method') === 'S256' &&
      asked.get('code_challenge')?.length === 43 &&
      openid === (provider !== 'github') &&
      asked.has('nonce') === openid;
    if (!valid) return new Response('invalid request', { status: 400 });
    const answer = new URLSearchParams({ state: asked.get('state') ?? '' });
    if (HOSTS[provider].iss) answer.set('iss', HOSTS[provider].issuer);
    if (this.authorizeError) {
      answer.set('error', this.authorizeError);
    } else {
      const code = `CODE-${randomUUID()}`;
      this.#codes.set(code, { provider, asked, user: this.user });
      answer.set('code', code);
    }
    return Response.redirect(`${asked.get('redirect_uri')}?${answer}`, 302);
  }

  #token(provider: ProviderId, sent: URLSearchParams): Response {
    const code = sent.get('code') ?? '';
    const issued = this.#codes.get(code);
    this.#codes.delete(code);
    const challenge = createHash('sha256').update(sent.get('code_verifier') ?? '');
    const valid =
      issued?.provider === provider &&
      sent.get('grant_type') === 'authorization_code' &&
      sent.get('client_id') === CLIENTS[provider].id &&
      sent.get('client_secret') === CLIENTS[provider].secret &&
      sent.get('redirect_uri') === issued.asked.get('redirect_uri') &&
      challenge.digest('base64url') === issued.asked.get('code_challenge');
    if (!valid) {
      // GitHub reports errors with status 200
      return Response.json(
        { error: 'invalid_grant' },
        { status: provider === 'github' ? 200 : 400 },
      );
    }
    const token = `ACCESS-${randomUUID()}`;
    this.#tokens.set(token, issued.user);
    const answer = { access_token: token, token_type: 'bearer' };
    if (provider === 'github') return Response.json({ ...answer, scope: '' });
    const now = Math.floor(Date.now() / 1000);
    const idToken = this.#sign(
      this.claims({
        iss: HOSTS[provider].issuer,
        aud: CLIENTS[provider].id,
        sub: issued.user,
        nonce: issued.asked.get('nonce'),
        iat: now,
        exp: now + 3600,
        name: 'NAME',
        email: 'EMAIL@example.org',
      }),
    );
    return Response.json({ ...answer, expires_in: 3600, id_token: idToken });
  }

  #sign(claims: Claims): string {
    const header = { alg: 'RS256', kid: 'stand-in', typ: 'JWT', ...this.header };
    const input = `${base64url(header)}.${base64url(claims)}`;
    const key = this.signWith ?? KEY.privateKey;
    return `${input}.${sign('sha256', Buffer.from(input), key).toString('base64url')}`;
  }
}
