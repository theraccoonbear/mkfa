import * as oauth from 'oauth4webapi';
import { SafeError } from '../log.ts';
import type { ProviderId, ProviderKeys } from './config.ts';

/** For all requests of one exchange; under the time that open requests get at shutdown. */
const TIMEOUT_MS = 6000;

type Server = oauth.AuthorizationServer & { readonly authorization_endpoint: string };

interface Definition {
  readonly server: Server;
  readonly scope?: string;
  /** For a provider without ID tokens: where the user's id is. */
  readonly userUrl?: string;
}

/** From each provider's documentation and metadata; sources and dates are in ADR-1014. */
const DEFINITIONS: Record<ProviderId, Definition> = {
  google: {
    server: {
      issuer: 'https://accounts.google.com',
      authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
      token_endpoint: 'https://oauth2.googleapis.com/token',
      jwks_uri: 'https://www.googleapis.com/oauth2/v3/certs',
      id_token_signing_alg_values_supported: ['RS256'],
      authorization_response_iss_parameter_supported: true,
    },
    // Google requires "profile" or "email" beside "openid"
    scope: 'openid profile',
  },
  facebook: {
    server: {
      issuer: 'https://www.facebook.com',
      authorization_endpoint: 'https://www.facebook.com/v27.0/dialog/oauth',
      token_endpoint: 'https://graph.facebook.com/v27.0/oauth/access_token',
      jwks_uri: 'https://www.facebook.com/.well-known/oauth/openid/jwks/',
      id_token_signing_alg_values_supported: ['RS256'],
    },
    scope: 'openid',
  },
  github: {
    server: {
      issuer: 'https://github.com/login/oauth',
      authorization_endpoint: 'https://github.com/login/oauth/authorize',
      token_endpoint: 'https://github.com/login/oauth/access_token',
      authorization_response_iss_parameter_supported: true,
    },
    userUrl: 'https://api.github.com/user',
  },
};

export interface Attempt {
  readonly state: string;
  readonly nonce: string;
  readonly verifier: string;
}

export interface Provider {
  /** Where the browser asks the user. */
  authorizationUrl(attempt: Attempt): Promise<string>;
  /** The provider's stable id of the user, from the parameters it sent the browser back with. */
  identify(params: URLSearchParams, attempt: Attempt): Promise<string>;
}

/** The user or the provider said no, as opposed to a response that is not acceptable. */
export const isDenial = (error: unknown): boolean =>
  error instanceof oauth.AuthorizationResponseError && error.error === 'access_denied';

export function createProvider(
  id: ProviderId,
  keys: ProviderKeys,
  redirectUri: string,
  fetcher: typeof fetch = fetch,
): Provider {
  const { server, scope, userUrl } = DEFINITIONS[id];
  const client = { client_id: keys.id };

  return {
    async authorizationUrl({ state, nonce, verifier }) {
      const url = new URL(server.authorization_endpoint);
      url.search = new URLSearchParams({
        client_id: keys.id,
        redirect_uri: redirectUri,
        response_type: 'code',
        state,
        code_challenge: await oauth.calculatePKCECodeChallenge(verifier),
        code_challenge_method: 'S256',
        ...(scope !== undefined && { scope, nonce }),
      }).toString();
      return url.href;
    },

    async identify(params, { state, nonce, verifier }) {
      const options = {
        [oauth.customFetch]: fetcher as (url: string, init: object) => Promise<Response>,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      };
      const response = await oauth.authorizationCodeGrantRequest(
        server,
        client,
        oauth.ClientSecretPost(keys.secret),
        oauth.validateAuthResponse(server, client, params, state),
        redirectUri,
        verifier,
        options,
      );
      if (userUrl === undefined) {
        const tokens = await oauth.processAuthorizationCodeResponse(server, client, response, {
          expectedNonce: nonce,
          requireIdToken: true,
        });
        await oauth.validateApplicationLevelSignature(server, response, options);
        const claims = oauth.getValidatedIdTokenClaims(tokens);
        if (!claims) throw new SafeError('no ID token');
        return claims.sub;
      }
      const tokens = await oauth.processAuthorizationCodeResponse(server, client, response);
      const user = await oauth.protectedResourceRequest(
        tokens.access_token,
        'GET',
        new URL(userUrl),
        new Headers({ accept: 'application/json' }),
        null,
        options,
      );
      if (user.status !== 200) throw new SafeError(`the user request answered ${user.status}`);
      const { id: subject } = (await user.json()) as { id?: unknown };
      if (!Number.isSafeInteger(subject) || Number(subject) <= 0) {
        throw new SafeError('the user has no id');
      }
      return String(subject);
    },
  };
}
