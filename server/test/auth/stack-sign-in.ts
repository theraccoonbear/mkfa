import { api, authorize, collect, statuses, tokenOf, verifier } from './stack-app.ts';

// Signs in and out against the running stack: scripts/stack-test.sh runs this
// next to the stand-in and compares what it prints.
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
