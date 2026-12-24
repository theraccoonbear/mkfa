import { createHash, randomBytes } from 'node:crypto';

// The app and the browser against the running stack, for the scripts that
// scripts/stack-test.sh runs next to the stand-in.
export const SERVER = 'http://server:3000';
const PUBLIC = 'https://api.mkfa.example';
const REDIRECT = 'example.mkfa:/signed-in';

export const verifier = randomBytes(32).toString('base64url');
const code_challenge = createHash('sha256').update(verifier).digest('base64url');

export function api(
  method: string,
  path: string,
  token?: string,
  body?: object,
): Promise<Response> {
  return fetch(`${SERVER}/auth${path}`, {
    method,
    headers: {
      ...(token && { authorization: `Bearer ${token}` }),
      ...(body && { 'content-type': 'application/json' }),
    },
    ...(body && { body: JSON.stringify(body) }),
  });
}

/** Up to the code that the app receives. */
export async function authorize(provider: string, user: number, token?: string): Promise<string> {
  const state = randomBytes(16).toString('base64url');
  const flow = {
    provider,
    redirect_uri: REDIRECT,
    code_challenge,
    state,
    link: token !== undefined,
  };
  const { url } = (await (await api('POST', '/flows', token, flow)).json()) as { url: string };
  const visit = (to: string, cookie = '') =>
    fetch(to.replace(PUBLIC, SERVER), { redirect: 'manual', headers: { cookie } });
  const next = (response: Response) => response.headers.get('location') ?? '';

  const opened = await visit(url);
  const [cookie = ''] = (opened.headers.get('set-cookie') ?? '').split(';');
  const agreed = await visit(`${next(opened)}&login=${user}`);
  const target = next(await visit(next(agreed), cookie));
  const answer = new URLSearchParams(target.slice(REDIRECT.length + 1));
  if (!target.startsWith(`${REDIRECT}?`) || answer.get('state') !== state) {
    throw new Error(`not back in the app: ${target}`);
  }
  return answer.get('code') ?? `error ${answer.get('error')}`;
}

export const collect = (code: string) =>
  api('POST', '/sessions', undefined, { code, code_verifier: verifier });
export const tokenOf = async (response: Response) =>
  ((await response.json()) as { token: string }).token;
export const statuses = (responses: Response[]) =>
  responses
    .map(({ status }) => status)
    .sort()
    .join(' ');
