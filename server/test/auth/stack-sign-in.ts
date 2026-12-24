import { createHash, randomBytes } from 'node:crypto';

// Plays the app and the browser against the running stack: scripts/stack-test.sh
// runs this next to the stand-in and compares what it prints.
const SERVER = 'http://server:3000';
const PUBLIC = 'https://api.mkfa.example';
const REDIRECT = 'example.mkfa:/signed-in';

const verifier = randomBytes(32).toString('base64url');
const code_challenge = createHash('sha256').update(verifier).digest('base64url');

function api(method: string, path: string, token?: string, body?: object): Promise<Response> {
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
async function authorize(provider: string, user: number, token?: string): Promise<string> {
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

const collect = (code: string) =>
  api('POST', '/sessions', undefined, { code, code_verifier: verifier });
const tokenOf = async (response: Response) => ((await response.json()) as { token: string }).token;
const statuses = (responses: Response[]) =>
  responses
    .map(({ status }) => status)
    .sort()
    .join(' ');
const five = [0, 1, 2, 3, 4];

const code = await authorize('google', 1);
const collected = await Promise.all(five.map(() => collect(code)));
console.log('one code, collected five times at once:', statuses(collected));
const created = collected.find(({ status }) => status === 201);
if (!created) throw new Error('no session');
const token = await tokenOf(created);

const linking = await authorize('github', 2, token);
const linked = await api('POST', '/account/providers', token, {
  code: linking,
  code_verifier: verifier,
});
console.log('linking:', linked.status);
console.log('account:', await (await api('GET', '/account', token)).text());
const unlinked = await Promise.all(
  ['google', 'github'].map((provider) => api('DELETE', `/account/providers/${provider}`, token)),
);
console.log('both providers, unlinked at once:', statuses(unlinked));

const codes: string[] = [];
while (codes.length < 5) codes.push(await authorize('facebook', 3));
const sessions = await Promise.all(codes.map(collect));
console.log('a new person, five times at once:', statuses(sessions));
if (process.argv[2] === 'leave') process.exit();

const [first = ''] = await Promise.all(sessions.map(tokenOf));
console.log(
  'deleting both accounts:',
  statuses([await api('DELETE', '/account', token), await api('DELETE', '/account', first)]),
);
