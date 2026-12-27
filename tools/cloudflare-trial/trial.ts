// Deploys, measures and removes the Worker of the trial. Runs in the pinned
// container, see trial.sh.
// Usage: node trial.ts deploy|measure|remove
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NAME } from './contract.ts';
import { measure } from './measure.ts';

const here = import.meta.dirname;
const WRANGLER = join(here, 'node_modules/.bin/wrangler');
const CONFIG = join(here, 'wrangler.json');
const API = process.env.CLOUDFLARE_API_BASE_URL ?? 'https://api.cloudflare.com/client/v4';
const state = process.env.TRIAL_STATE ?? join(here, '../../build/cloudflare-trial');
const SECRETS = join(state, 'secrets.json');
const DEPLOYED = join(state, 'deployed.ndjson');
const SAMPLES = join(state, 'samples.ndjson');
const TAIL_ERRORS = join(state, 'tail-errors.log');

const { name } = JSON.parse(readFileSync(CONFIG, 'utf8')) as { name: string };
if (name !== NAME) throw new Error(`wrangler.json is for ${name}, not for ${NAME}`);

function wrangler(args: string[], options: { quiet?: boolean; env?: NodeJS.ProcessEnv } = {}) {
  const { status, stdout, error } = spawnSync(WRANGLER, args, {
    stdio: ['ignore', options.quiet ? 'pipe' : 'inherit', 'inherit'],
    encoding: 'utf8',
    env: { ...process.env, ...options.env },
  });
  if (error) throw error;
  return { status, stdout };
}

function deploy(): void {
  mkdirSync(state, { recursive: true });
  rmSync(DEPLOYED, { force: true });
  const secret = randomBytes(32).toString('base64url');
  rmSync(SECRETS, { force: true });
  writeFileSync(SECRETS, JSON.stringify({ TRIAL_SECRET: secret }), { mode: 0o600 });
  const { status } = wrangler(
    ['deploy', '--config', CONFIG, '--name', NAME, '--secrets-file', SECRETS],
    { env: { WRANGLER_OUTPUT_FILE_PATH: DEPLOYED } },
  );
  if (status !== 0) throw new Error(`wrangler deploy ended with ${status}`);
  console.log(`Deployed: ${address()}`);
}

/** Where wrangler said that it put the Worker. */
function address(): string {
  const entries = readFileSync(DEPLOYED, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as { type: string; worker_name?: string; targets?: string[] });
  const { worker_name, targets = [] } = entries.findLast(({ type }) => type === 'deploy') ?? {};
  const [target = '', ...others] = targets;
  if (
    worker_name !== NAME ||
    others.length > 0 ||
    !new RegExp(`^https://${NAME}\\.[a-z0-9-]+\\.workers\\.dev$`).test(target)
  ) {
    throw new Error(`not the address of ${NAME} alone: ${worker_name} ${targets.join(' ')}`);
  }
  return target;
}

/** Everything of the account that has the name of the trial. The login stays in this process. */
async function left(): Promise<string[]> {
  const read = (args: string[]) => {
    const { status, stdout } = wrangler(args, { quiet: true });
    if (status !== 0) throw new Error(`wrangler ${args.join(' ')} ended with ${status}`);
    return JSON.parse(stdout) as Record<string, unknown>;
  };
  const { token } = read(['auth', 'token', '--json']);
  if (typeof token !== 'string') throw new Error('wrangler has no token');
  const { accounts } = read(['whoami', '--json']) as { accounts?: { id: string }[] };
  const known = accounts?.map(({ id }) => id) ?? [];
  const account = process.env.CLOUDFLARE_ACCOUNT_ID ?? known[0];
  if (!account || (!process.env.CLOUDFLARE_ACCOUNT_ID && known.length !== 1)) {
    throw new Error(`${known.length} accounts: CLOUDFLARE_ACCOUNT_ID has to name one`);
  }
  const list = async (path: string) => {
    const response = await fetch(`${API}/accounts/${account}/workers/${path}`, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(30_000),
    });
    const answer = (await response.json()) as {
      success: boolean;
      result: { id: string; script?: string }[] | null;
    };
    if (!response.ok || !answer.success || !answer.result) {
      throw new Error(`${path}: status ${response.status}`);
    }
    return answer.result;
  };
  const scripts = await list('scripts');
  const namespaces = await list('durable_objects/namespaces?per_page=1000');
  return [
    ...scripts.filter(({ id }) => id === NAME).map(() => 'the Worker'),
    ...namespaces.filter(({ script }) => script === NAME).map(() => 'its objects'),
  ];
}

async function remove(): Promise<void> {
  if ((await left()).length === 0) console.log(`There is no ${NAME}.`);
  else {
    const { status } = wrangler(['delete', '--config', CONFIG, '--name', NAME]);
    let still: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      still = await left();
      if (still.length === 0) break;
      await new Promise((done) => setTimeout(done, 3000));
    }
    if (still.length > 0) {
      throw new Error(`still there: ${still.join(' and ')} (wrangler delete ended with ${status})`);
    }
    console.log(`Removed and checked: neither ${NAME} nor its objects are in the account.`);
  }
  rmSync(SECRETS, { force: true });
  rmSync(DEPLOYED, { force: true });
}

switch (process.argv[2]) {
  case 'deploy':
    deploy();
    break;
  case 'measure':
    await measure({
      // the dry run answers for the address, which exists only at Cloudflare
      origin: process.env.TRIAL_ORIGIN ?? address(),
      secret: (JSON.parse(readFileSync(SECRETS, 'utf8')) as { TRIAL_SECRET: string }).TRIAL_SECRET,
      tail: [WRANGLER, 'tail', NAME, '--config', CONFIG, '--format', 'json'],
      samples: SAMPLES,
      tailErrors: TAIL_ERRORS,
    });
    break;
  case 'remove':
    await remove();
    break;
  default:
    console.error('usage: node trial.ts deploy|measure|remove');
    process.exit(2);
}
