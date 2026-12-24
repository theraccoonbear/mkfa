# ADR-1014: The backend signs users in and hands the app a session of its own

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

Accounts come from Google, Facebook and GitHub, without passwords of our own (#14). The app is a public client: it cannot keep a secret, and on a phone another app may receive its redirects. [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252) (October 2017) and [RFC 9700](https://www.rfc-editor.org/rfc/rfc9700) (January 2025) say what follows from that. The app half is #28.

What the providers offer, read on 2026-12-24:

| | Google | Facebook | GitHub |
|---|---|---|---|
| Protocol | [OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect) (page of 2026-11-19) | [OpenID Connect](https://developers.facebook.com/documentation/facebook-login/guides/advanced/oidc-token) (undated), marked "still in testing" | [OAuth 2.0](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps) (undated) |
| PKCE with S256 | In the [metadata](https://accounts.google.com/.well-known/openid-configuration) only | Yes | Yes |
| Nonce | Yes | Yes | No ID token, so none |
| `iss` in the response (RFC 9207) | In the metadata | Not mentioned | In the [metadata](https://github.com/.well-known/oauth-authorization-server/login/oauth) |
| Stable user id | `sub`, "never reused" | `sub`, different for every app ("pairwise" in the [metadata](https://www.facebook.com/.well-known/openid-configuration)) | `id` from [`GET /user`](https://docs.github.com/en/rest/users/users); GitHub [says](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/best-practices-for-creating-an-oauth-app) to use it, not the handle or the address |
| Least scope | `openid` with `profile` or `email` | `openid` | None |

## Decision

**Two codes.** The app never sees anything of the provider. It proves itself to our backend with a verifier of its own, and the backend proves itself to the provider with the client secret and a second PKCE pair.

1. `POST /auth/flows`: provider, redirect target, the app's S256 challenge and state. Answers a one-time URL.
2. The browser opens that URL, gets a cookie and is sent to the provider.
3. The provider returns to `/auth/callback/PROVIDER`. The backend exchanges the code and redirects to the app with a code of ours, valid for 2 minutes.
4. `POST /auth/sessions`: that code and the verifier. Answers the session token.

Steps 1 to 3 have 10 minutes. Each works once: a flow is one row, found by the hash of the one secret that leads to the next step, and that secret is replaced in the statement that finds it.

| Attack | What stops it |
|---|---|
| Another app receives the redirect | Our code is useless without the verifier, and any attempt uses it up |
| A victim is sent somebody else's callback URL | The cookie: only the browser that opened the flow can finish it. The app also ignores a state that is not its own |
| A victim is sent a link that adds their identity to the attacker's account | Linking is completed in step 4 with the session of the account that began it, not in the callback |
| Open redirect | Targets are compared as whole strings with `AUTH_REDIRECTS`; a callback without a valid flow redirects nowhere |
| Provider's code replayed or injected | State used up before the exchange; PKCE; the nonce at Google and Facebook |
| Mix-up of providers | One callback path per provider; `iss` where the provider sends it |
| Forged ID token | Signature against the provider's published keys, RS256 only; issuer, audience, expiry, nonce |

**Where a provider lacks something.** GitHub has no ID token and no nonce: the identity is read with the access token that came straight from its token endpoint over TLS, and PKCE ties the code to the flow. Facebook documents no `iss`: the callback path and the issuer in the ID token take its place. Whether Facebook checks the verifier when the client secret is sent as well is not documented; the nonce protects that flow in any case (RFC 9700, section 2.1.1).

**Sessions.** 256 random bits, of which the database has the SHA-256. A session ends after 90 days without use and one year after signing in at the latest. The periods are long because hiking is seasonal, and a session opens nothing but this app's data. The token is not rotated: an app that is often offline would lose its session whenever the answer with the new token got lost. In exchange, a stolen token works until it expires or the user signs out everywhere.

**Accounts.** An identity is a provider and its user id, and belongs to one account. Email addresses are not requested, except that Google makes us choose between `email` and `profile`, and we take `profile`; nothing of it is kept. Neither are names, because nothing shows them, nor provider tokens. An account has at most one identity per provider. Accounts are never merged: linking an identity that another account has is refused, and so is unlinking the last one.

**Deletion.** Everything that belongs to an account refers to it with `on delete cascade`, directly or through another table. A test reads the constraints of the migrated schema and fails for a later table that does not.

**Rights.** The four tables take the default rights of ADR-1017; `serve` cannot change their schema.

**Limits.** Per client address, with the limiter of ADR-1008: 20 new flows a minute and 200 a day, 120 other requests a minute.

**Libraries.** [`oauth4webapi`](https://github.com/panva/oauth4webapi) 3.8.9 for the exchange and all validation: no dependencies, OpenID certified, about 30 million downloads a week. `openid-client`, by the same author, adds a layer and dependencies for discovery that is not needed. `arctic` does not check the signature or claims of ID tokens. [`@fastify/cors`](https://github.com/fastify/fastify-cors) 11.4.3 lets the web build call `/auth` from the origins in `AUTH_REDIRECTS`, without cookies. Both are pinned exactly. The providers' addresses are constants, so starting needs no network.

**Tests.** A stand-in answers at the providers' real addresses. In the unit tests it replaces `fetch`, and the SQL runs in PGlite, PostgreSQL compiled to WebAssembly (development only, 28 MB). In `make stack-test` it is a TLS server under the real host names, so the image needs no test setting.

## Consequences

- **Not tried against the live providers**, which needs registered apps. Facebook's "testing" notice makes it the likeliest to differ.
- With a private-use scheme, an app that poses as ours can still run a whole sign-in of its own if the user agrees at the provider (RFC 8252, section 8.6). Only redirects to https links claimed by the app prevent that.
- Google's documentation also allows the issuer `accounts.google.com` without a scheme; such a token would be refused.
- Callback URLs hold codes and states. They are used up at once, but a proxy should not log queries under `/auth`.
- The nonce and the verifier towards the provider are stored readable while a flow is open; they are worthless without the client secret.
- Unlinking a provider or changing its password leaves sessions open. Signing out everywhere closes them.
- A provider that is switched off locks out accounts that have no other.
- Facebook's app-scoped ids change with the app registration, so that registration must be kept.
