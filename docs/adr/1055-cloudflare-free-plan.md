# ADR-1055: The backend fits Cloudflare's free plan if it is rewritten around one Durable Object per account

- **Status:** Proposed
- **Date:** 2026-12-24

## Context

The backend is to run on Cloudflare's free plan if it fits (#55). The free plan has no containers, so it means a rewrite. The question had to be answered by measurement first.

An account with a Worker on D1 exists already, for the project [Super-Spaceguy-Shooter](https://github.com/theraccoonbear/Super-Spaceguy-Shooter) (SSS). Its layout, tests and deployment are the pattern here unless a reason is given.

All statements about Cloudflare are from its documentation, read on 2026-12-24.

## Recommendation

**Yes, with conditions.** On a current server processor every request that was measured stays under 10 ms of CPU time in the recommended form, most of them under 5 ms, once a request carries at most 1,000 segments. 5 GB hold about 25,000 hours of recording if the app compresses the pieces. On a busy laptop of 2017 the typical values still fit, but some single ones do not, so there is no large reserve.

- Each account gets its own [Durable Object](https://developers.cloudflare.com/durable-objects/) with SQLite: a small server with a database of its own, of which Cloudflare runs exactly one. One more object, the directory, knows which identity belongs to which account. D1 is not used.
- A trial deployment comes first (issue 1 below). If the real CPU times do not fit, only that issue is lost.
- The smallest paid step is [Workers Paid](https://developers.cloudflare.com/workers/platform/pricing/) at 5 USD a month: 30 s of CPU time instead of 10 ms, the same code, a new deployment.
- The same code also runs in a container on a server of one's own, so this is not a one-way street.

## Measurements

`make cloudflare-fit` runs the work of the costliest requests in `workerd`, Cloudflare's open-source runtime, in the pinned container without an account. It uses the backend's own validation, land adapter and sign-in; providers and PAD-US are answered by the stand-ins of the tests, outside the measured process. The code is in `tools/cloudflare-fit`, with its own lock file.

CPU time is what the scheduler counted for all threads of the process, not elapsed time. "First" is the first such request to a new process: median, and largest of 8. With few users most requests will be like it. "Later" is the median of 60 requests after 150 others, when the code has been optimised. Each value includes what a request without any work costs (first row). All values in ms.

| | EPYC, first | largest | later | Laptop, first | largest | later |
|---|---|---|---|---|---|---|
| Request without work | 0.5 | 1.8 | 0.4 | 0.9 | 1.0 | 0.8 |
| Worker passes 183 KB on to an object, unread | 1.0 | 1.2 | 0.7 | 2.1 | 2.2 | 1.4 |
| **Store the longest piece (183 KB), gzipped by the app** | 3.1 | 3.7 | 1.2 | 6.0 | 6.9 | 3.3 |
| The same as plain JSON | 3.8 | 3.9 | 2.1 | 7.1 | 8.0 | 4.0 |
| The same as plain JSON in D1 | 4.9 | 5.2 | 2.8 | 9.9 | 10.4 | 5.8 |
| The same, one row per fix | 11.0 | 11.6 | 3.8 | 23.0 | 27.6 | 11.7 |
| Plain JSON, regrouped and deflated by the server | 8.1 | 9.4 | 1.7 | 16.6 | 18.6 | 3.6 |
| 1000 fixes as doubles (64 KB) | 2.3 | 2.8 | 0.9 | 7.8 | 8.6 | 2.9 |
| The same, regrouped and deflated by the app | 4.9 | 6.5 | 1.6 | 13.0 | 14.9 | 3.2 |
| 500 fixes, plain JSON | 3.5 | 3.8 | 1.3 | 7.5 | 17.1 | 8.0 |
| 250 fixes, plain JSON | 2.0 | 2.2 | 1.1 | 3.7 | 4.8 | 2.2 |
| **First request, 5000 segments (430 KB)** | 9.1 | 10.2 | 3.2 | 19.4 | 26.6 | 8.5 |
| The same again, compared | 4.7 | 5.8 | 2.6 | 11.8 | 13.3 | 8.3 |
| First request, 1000 segments | 4.8 | 6.3 | 1.1 | 9.3 | 17.3 | 3.6 |
| Download 5000 segments | 1.3 | 1.5 | 1.0 | 2.2 | 4.3 | 1.5 |
| **Download the longest piece, as the app gzipped it** | 1.5 | 1.7 | 1.1 | 2.7 | 9.9 | 2.5 |
| **Sign-in callback, Google**, signature included | 3.9 | 5.7 | 1.3 | 8.4 | 21.3 | 2.0 |
| Sign-in callback, GitHub | 3.2 | 4.4 | 1.4 | 6.2 | 6.8 | 2.5 |
| **Land lookup, PAD-US** (later: from the cache) | 4.2 | 4.5 | 0.5 | 8.3 | 9.0 | 1.0 |

EPYC: AMD EPYC 9V45, a GitHub runner with nothing else to do, whole measurement twice; load 1 to 2 on 4 cores. Laptop: Intel i5-7260U of 2017, 4 threads, shared with other builds; load 7 to 15. There the whole table was measured once and the rows for segments, gzip, sign-in and land twice. The larger value of the runs is shown. Load does not count as CPU time but makes it longer, through shared caches and cores.

### What this says about Cloudflare

- Cloudflare's [current servers](https://blog.cloudflare.com/gen13-config/) have an AMD EPYC 9965, those before them an EPYC 9684X. Which one runs a request is not known. The runner's EPYC 9V45 is a server processor too, so it is taken as the estimate, and the laptop, about twice as slow, as the bad case. No factor was calculated, because none could be verified.
- The values include HTTP handling, miniflare's own code and the database, which Cloudflare may count differently or not at all.
- They leave out what a complete request adds: the check of the session (under 1 ms with a database of its own) and the rate limit.
- Uncertain: how busy Cloudflare's servers are, their clock rate, and what exactly is counted inside an object.
- A first deployment has to measure `cpuTime` for each row above, after idle time and in a series, and has to find the limit of an object by running into it.

### The trial

`tools/cloudflare-trial/trial.sh` deploys the measuring code as the Worker `mkfa-trial`, measures it from outside and removes it with its objects (#120). `trial.sh dry-run` does the same against a stand-in for Cloudflare, without an account.

- **CPU time without stored logs.** The logs stay switched off as described under Privacy. `wrangler tail --format json` shows the [live log](https://developers.cloudflare.com/workers/observability/logs/real-time-logs/) while the measurement runs, with `cpuTime`, `wallTime` and `outcome` of each call, one for the Worker and one for the object. Cloudflare keeps nothing of it. The client keeps those values and an id, not the address that the log also holds.
- **A secret in a header** and a **total of 3,000 requests** for each deployment, counted by one object, protect the daily limits that the account shares. So each measured request includes a call to a second object, as a real one will include a call for its session.
- **First requests** are the first after 150 s without any, since an object leaves the memory [after 70 to 140 s](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/). Whether the isolate was new cannot be chosen, so the Worker says how often it had done the same work, and the table counts it.
- **The limit of an object** is looked for with a loop of a given number of steps, because the clock stands still while a Worker calculates.
- **The pace of the live log.** The [live log](https://developers.cloudflare.com/workers/observability/logs/real-time-logs/) "may enter sampling mode" under high traffic and then drops messages; the documentation gives no rate. The second run of #120 sent its requests one after the other without a pause. All 1,701 were answered with 200, but 435 of the 702 counted ones were missing in the log, and the run stopped at the limit of 10 %. The counted requests after a pause and to new objects were all in the log. In each series the first 11 requests were, and then mostly every second to every tenth, fewer for the quicker kinds (4 of 160 for the request without work, which came right after the last round). Every entry that came at all came before the client had its answer, so the log was not late but dropped entries. Since then:
  - Two requests start at least **2 s** apart (`SPACING_MS`), in the rounds, the series and the search for the CPU limit. After a pause, 10 to 14 requests in a row were all in the log; the slowest series, 5,000 segments, kept about every second one at its own speed. The client did not record the time of each request, so 2 s is a margin on that, not a measured rate; `samples.ndjson` now records when each request was sent and how long its answer took.
  - Each series begins after **60 s** without a request (`COOL_DOWN_SECONDS`), so that a sampling mode of the series before can end. After 150 s the log was complete again.
  - The client waits up to 20 s for late entries after each round, each series and before counting the missing ones. It returns as soon as all have come.
  - There is no warm-up request after a pause: the counted requests after a pause were all in the log, and a warm-up would start the Worker, which is what the first request is meant to find.
  - `wrangler tail` writes a lost connection and its attempts to reconnect to its error output, and its notices about the sampling mode (`overload`, `overload-stop`) as JSON among the entries. Both go to `build/cloudflare-trial/tail-errors.log`, with the secret blanked out, and the run ends with a summary of them.
  - The measured quantities and the limit of 10 % are unchanged. Requests to new objects in a round are now 2 s apart instead of right after each other; those objects are still not in memory. The run prints its longest length first, about 2 h 11 min with the usual settings, and stops at 1.25 times that plus 10 minutes, about 2 h 55 min.

#### Logging in

Wrangler runs in the pinned container (`container.sh`, with the engine of ADR-1128), with its login in `~/.config/mkfa-cloudflare`, mode 700, mounted at `/login` and nowhere else. Under SELinux enforcing that directory is mounted with `Z`, a label private to the running container, unlike the checkout's shared `z`, so no other container can read it. The dry run never mounts it.

Wrangler 4.177.0 (read in its `wrangler-dist/cli.js`) has two OAuth flows:

- By default it listens on `localhost:8976` and Cloudflare redirects the browser to the fixed address `http://localhost:8976/oauth/callback`; it gives up after 120 s. In a container `localhost` is the container's own, so the redirect cannot arrive. `--callback-host` and `--callback-port` change only where it listens, not the address of the redirect.
- `--device` uses the device authorization grant (RFC 8628): it prints an address and a code and asks Cloudflare until the request is approved, at most 300 s or the code's own lifetime, whichever is shorter. No port is needed.

`login.sh` uses `--device` and `--browser=false`, with no port published. `login.sh --callback` is the fallback: it publishes port 8976 on `127.0.0.1` only, for that one run, and wrangler listens on `0.0.0.0` inside the container, which is reachable only through that port. Both run under `timeout 600`.

Steps, by the owner of the account, on the machine with the checkout and a browser:

1. `tools/cloudflare-trial/login.sh`. It installs the pinned packages first if needed.
2. Within 5 minutes, open the address it prints, check that the code shown matches, sign in to the Cloudflare account meant for the trial and approve. Wrangler prints `Successfully logged in.` and stops.
3. If the device flow is refused, run `tools/cloudflare-trial/login.sh --callback` instead and open the link it prints within 2 minutes in a browser on the same machine. If the browser cannot reach `localhost:8976` after approving, replace `localhost` with `127.0.0.1` in the address bar and load it again.
4. `tools/cloudflare-trial/wrangler.sh whoami` shows the account. `tools/cloudflare-trial/wrangler.sh logout` ends the login.

**An API token instead.** If `~/.config/mkfa-cloudflare/api-token` exists, `token.sh` reads it in the container and sets `CLOUDFLARE_API_TOKEN`, which wrangler then uses instead of the OAuth login. It is read in the container so that it never appears on the engine's command line. Creating such a token, limited to editing Workers of that one account, is the owner's action in the Cloudflare dashboard; nothing here creates one.

Whether Cloudflare grants the device flow to wrangler's client was not tried, because trying it would start a login.

### The CPU limit

- [10 ms for each request](https://developers.cloudflare.com/workers/platform/limits/#cpu-time). Waiting for the network or a database does not count; parsing, checking and compressing do.
- A request over the limit is ended, and the client gets [error 1102](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1102/), a page of Cloudflare's instead of our JSON. The app has to treat it as "try later", with growing pauses.
- There is "some built-in flexibility" for a Worker that "infrequently runs over the configured limit"; one that does so consistently is ended. No number is given, so nothing here counts on it.
- For a Durable Object the documentation contradicts itself. The [table of its limits](https://developers.cloudflare.com/durable-objects/platform/limits/) says 30 s for each request, without naming a plan. The [FAQ on the same page](https://developers.cloudflare.com/durable-objects/platform/limits/#can-i-increase-durable-objects-cpu-limit) says objects have "the same per invocation CPU limits as any Workers do", and links to the table with 10 ms for the free plan. The limits page of Workers [advises](https://developers.cloudflare.com/workers/platform/limits/#cpu-time) moving expensive work to objects. This decision counts on 10 ms; 30 s would be a gift.

### What a smaller or packed form does

- **Gzip by the app** is the best trade: the server unpacks, checks and keeps the bytes as they came, and a download passes them on. It costs less than storing plain JSON, takes 40 % of the space, and any tool can read it.
- **Compressing on the server** costs most and gains nothing over this.
- **Packed doubles, regrouped and deflated by the app** take half of that space again, but cost more CPU time and are a format of our own, which ADR-1043 rejected. It stays possible if space runs out.
- **Smaller pieces** help less than expected, because much of the first request is code that runs for the first time. They would double the requests and rows.
- **5,000 segments** in one request reach the limit. 1,000 take half as long. That is still one every 43 s for 12 hours, but an imported file (ADR-1042) with gaps can have more, and `MAX_SEGMENTS` is also the limit for imports. So either that limit is lowered, or longer lists are sent in parts, which keeps what works today and is preferred.

### Storage

Eight synthetic walks of 12 hours, as in ADR-1043; sizes of the SQLite file with indexes. The two sizes are for positions with all digits and rounded to 1e-7 degrees. D1 and a Durable Object gave the same sizes, so they share a row.

| | Bytes per fix | Hours in 5 GB | Rows written for 12 hours |
|---|---|---|---|
| Row per fix | 77 / 77 | 18,000 | 43,200 |
| JSON | 140 / 127 | 9,900 | 44 |
| **JSON, gzip** | 56 / 49 | 24,800 | 44 |
| Packed doubles | 66 / 66 | 21,000 | 44 |
| The same, regrouped and deflated | 30 / 30 | 46,300 | 44 |

With the rows for the recording itself, its index and its completion, 12 hours write about 50 rows and take 45 requests.

| Limit of the free plan | Enough for |
|---|---|
| 100,000 rows written a day | 2,000 recordings of 12 hours a day |
| 100,000 requests a day to Workers, and as many to objects | 2,200 recordings of 12 hours a day |
| 5 GB in all | 24,800 hours in all: 17 people with an hour a day for four years |
| 1 GB for one object | 4,900 hours for one account |

The 1 GB is in the [FAQ](https://developers.cloudflare.com/durable-objects/platform/limits/#what-happens-when-a-durable-object-exceeds-its-storage-limit); the table on the same page says 10 GB, limited by the 5 GB of the account. The limit of 50,000,000 fixes for each account (ADR-1043) would have to become 15,000,000.

**Storage is what runs out first**, not CPU time or requests.

## D1 or a Durable Object

| | D1 | Durable Object per account |
|---|---|---|
| Order of changes for each account | No lock and no open transaction: a [`batch`](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch) is atomic, but nothing can be decided between its statements. Each write would have to be put as conditions in SQL | One thread, and [`transactionSync`](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/#transactionsync) runs reads, decisions and writes without a gap. This replaces the row lock of ADR-1043 one to one |
| Same upload twice at once | Safe only with those conditions | Safe: one after the other |
| Where the work is done | In the Worker: 10 ms for certain | In the object: 10 ms or 30 s |
| Size | [500 MB for each database, 5 GB in all, 10 databases](https://developers.cloudflare.com/d1/platform/limits/) | 1 GB for each object, 5 GB in all |
| Largest row | 2 MB | 8 MB |
| Deleting an account | Rows, which count as written | [`deleteAll`](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/#deleteall), all or nothing |
| Going back in time | [7 days](https://developers.cloudflare.com/d1/reference/time-travel/), by command, whole database | [30 days](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/#pitr-point-in-time-recovery-api), by code in the object, one account at a time |
| Backup | Export by command | [Export](https://developers.cloudflare.com/durable-objects/observability/export-database/) of one object at a time, "not bulk exports or fleet-wide backups" |
| On a server of one's own | [Experimental](https://github.com/cloudflare/workerd#readme) in `workerd` | Supported |

SSS uses D1, which suits a leaderboard. Here 500 MB would hold 2,500 hours for everybody together, and the order of changes would become the hardest code of the backend. Using D1 for accounts beside objects for recordings was rejected as well: two kinds of storage, and one of them only experimental outside Cloudflare.

**Uploads.** Tried in `workerd` with a table of pieces and a change number:

| | Result |
|---|---|
| Connection cut in the middle of a body | Nothing stored; the repeated request completes the recording |
| Error after the insert, inside the transaction | Nothing stored |
| Process killed inside the transaction | Nothing stored after the restart, earlier pieces kept |
| 20 uploads of two pieces at once | Both stored once, one change number |
| D1: second statement of a batch fails | First one undone |

So nothing is left half written, provided the body is read before the transaction begins, and the app's repeated request (ADR-1043) stays safe. An answer lost after the commit is found out by the same repetition. An end by error 1102 could not be produced locally; it should act like the kill. Repeated content has to be compared after unpacking, since two versions of a library may compress the same text differently.

**Accounts.** The directory object holds identities and sign-in attempts. Being a single thread, it replaces the advisory lock of ADR-1014. Sessions live in the account's object, and the token begins with the account's id, so that a request needs one object, not two.

**Deleting an account** then spans two objects and is no longer one transaction: the directory first notes the deletion and drops the identities, then the account's object deletes everything, then the note is removed. An [alarm](https://developers.cloudflare.com/durable-objects/api/alarms/) repeats what was interrupted. The guarantee by foreign keys (ADR-1014) is replaced by "one object, one `deleteAll`".

**After a deletion** the content may be recoverable for up to 30 days through point-in-time recovery. The documentation does not say whether `deleteAll` ends that. The privacy text has to allow for it.

**Backups.** Going back in time protects against our mistakes, not against losing the Cloudflare account. A copy elsewhere needs a job that asks each object for its content. After a restore the cursor problem of ADR-1043 is unchanged.

## What replaces the rest

| Today | On Cloudflare |
|---|---|
| Limits a minute, in memory | [Rate limit binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) as in SSS: 10 or 60 s, approximate, counted for each Cloudflare location |
| Limits a day (sign-ins, lookups) | Not possible with the binding. A counter in an object, one row written for each counted request, under a keyed hash of the address |
| `TRUSTED_PROXIES` | `cf-connecting-ip`, set by Cloudflare |
| Cache of land answers | [Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/), one for each data centre. The documentation promises it for custom domains and is not clear about workers.dev. The key must be a keyed hash, not the position |
| Secrets in environment variables | [Secrets](https://developers.cloudflare.com/workers/configuration/secrets/), encrypted, not readable again after they are set |
| Role `serve` (ADR-1017) | None. Only the object's code reaches its database, but that code can also change the schema. For people and tokens, [roles](https://developers.cloudflare.com/workers/authorization/durable-objects/) |
| Migrations as a command | In the constructor of each object, before its first request |

## Privacy

- **Logs.** The rules of ADR-1007 stay for what our code writes. Cloudflare adds its own: a new Worker has [logs switched on](https://developers.cloudflare.com/workers/observability/logs/workers-logs/) and keeps method, URL and headers, the client's address among them, for up to 7 days. Bodies are never included, so no position gets there. URLs hold recording ids, and under `/auth` codes and one-time secrets, which Cloudflare's redaction only recognises by rules of thumb. The configuration therefore has to switch off `observability`, invocation logs and traces, and a test has to check it.
- Someone with access to the Cloudflare account can still [watch requests live](https://developers.cloudflare.com/workers/observability/logs/real-time-logs/).
- An uncaught error is logged with its message, so every handler needs the catch-all that `server/src/app.ts` has now.
- **Where the data is.** An object is created near the first request and can be [bound to a region](https://developers.cloudflare.com/durable-objects/reference/data-location/), which has to be decided before the first one exists. Data is [encrypted at rest](https://developers.cloudflare.com/durable-objects/reference/data-security/) with keys of Cloudflare's.
- **Who can read it.** Members of the Cloudflare account with the role Editor, through the dashboard or an export; anybody with a token that may deploy, since they can deploy code that reads it; and Cloudflare, technically. This is one more party than today.

## Limits, money and the shared account

- **No bill.** On the free plan [operations fail](https://developers.cloudflare.com/durable-objects/platform/pricing/) when a limit is reached, until 00:00 UTC; above the daily requests clients get [error 1027](https://developers.cloudflare.com/workers/platform/limits/#daily-requests). When storage is full, reading and deleting go on.
- When the rows of a day are used up, objects cannot start at all, so reading stops as well.
- Anybody can use up the 100,000 requests of a day, since refused requests count too. The backend is then away until midnight UTC. The app is offline-first, so nothing is lost.
- **Payment card.** The [sign-up](https://developers.cloudflare.com/fundamentals/account/create-account/) asks for an address and a password. Not tried; the account exists.
- **Shared by all Workers of an account:** the 100,000 requests a day; for D1 the rows a day, the 5 GB and the 10 databases; for objects their requests, running time, rows and 5 GB. The documentation gives D1 and objects separate tables and does not say whether their rows are counted together.
- With both projects on one account, a busy day of one stops the other, and a deployment token of one can overwrite the Worker of the other and read its data, because the permission is for all [scripts of the account](https://developers.cloudflare.com/fundamentals/api/reference/permissions/).
- So a **second free account** is recommended. Cloudflare [allows up to five more](https://developers.cloudflare.com/fundamentals/account/create-account/#create-an-additional-free-account) for an existing user, with a click.

**Address.** `mkfa.NAME.workers.dev` is free, and [meant for](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/) "personal or hobby projects that aren't business-critical".

| | Redirect address on workers.dev |
|---|---|
| Google | Meets the [rules](https://developers.google.com/identity/protocols/oauth2/web-server#uri-validation): https and a domain on the [public suffix list](https://publicsuffix.org/list/public_suffix_list.dat), which has `workers.dev`. The app's name is shown only [after verification](https://support.google.com/cloud/answer/15549049), which asks for proof of owning the domain. Whether that succeeds for a workers.dev name is not known |
| Facebook | Any exact https address; no rule against it was found in the [documentation](https://developers.facebook.com/docs/facebook-login/security/) |
| GitHub | Any [callback URL](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps#redirect-urls) |

So no domain is needed to begin. Changing the address later means changing all three registrations and the app. On workers.dev a [Browser Integrity Check](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/#browser-integrity-check-on-workersdev) refuses some default `User-Agent` values and cannot be switched off, so the app should send its own.

## Containers, tests and the way back

- **Development and tests** need no account: `workerd` runs in the pinned container, as the measurement shows. The image has no root certificates outside Node, which `workerd` needs in order to start. The unit tests would use Cloudflare's [Vitest integration](https://developers.cloudflare.com/workers/testing/vitest-integration/), as SSS does. Wrangler's reports are switched off with `WRANGLER_SEND_METRICS=false`.
- **Lost for the deployment:** what runs is no longer an image that was tested, but a script on a runtime that Cloudflare updates on its own. The limits, going back in time and the real network can be tried only there.
- **The way back** is short. `workerd` can be [hosted by oneself](https://github.com/cloudflare/workerd#readme), with an image and objects on a local disk. The measuring code, objects included, was started that way in the container and kept its data in SQLite files. A server of one's own needs a TLS proxy, `cf-connecting-ip` set by it, a replacement for the rate limit binding, and the exported files. Whether an exported file can be put in place there unchanged was not tried.

| ADR | What changes |
|---|---|
| 0004 | The image and the compose stack stop being the deployment. They stay as reference with `workerd` in place of Node and PostGIS |
| 1007 | Fastify, postgres.js, the migration runner, `PG*` variables and `/readyz` go; a bundler comes. The rules for logs stay |
| 1008 | Cache, limits and trusted proxies as above. Sources and answers stay |
| 1014 | Cascade, locks and the place of sessions. The protocol and all checks stay |
| 1017 | Replaced completely |
| 1043 | Lock, arrays, statement timeouts, body format, how long lists of segments are sent, and the limit for accounts. Ids, pieces, cursor and conflicts stay |

## Deployment under the project's rules

| Step | Who |
|---|---|
| Create the second account and its workers.dev name | Owner |
| Token "Edit Cloudflare Workers", for that account only, and the account id, both as secrets of a GitHub environment that accepts only `main` | Owner |
| Register the app with Google, Facebook and GitHub, and set their secrets | Owner |
| Approve publishing: each time in the GitHub environment, or once for all merges | Owner |
| Tests, bundle, check of the configuration | CI, without a token |
| Deploy, then ask `/livez` | CI, after the approval |

SSS deploys on every push to its main branch when `server/` changed. The same job is proposed, with two differences: the approval, because publishing needs an explicit go-ahead here, and Wrangler from the lock file in the pinned container. There is no migration step, because the objects migrate themselves.

## The alternative: a computer at home behind Cloudflare Tunnel

The backend stays as it is, and [`cloudflared`](https://developers.cloudflare.com/tunnel/) runs beside it in the compose stack. It only opens connections to the outside, so the router needs no change.

| | Cloudflare free plan | Computer at home |
|---|---|---|
| Work | The rewrite below | About 3 points: tunnel service, backup, runbook |
| Money | None | A [domain on Cloudflare](https://developers.cloudflare.com/tunnel/get-started/), paid each year, and power. [Quick tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) need none, but have changing addresses and no guarantee, so sign-in cannot use them |
| Limits | As above | The disk |
| Away when | A limit is reached | Power, internet or the computer fail, or it restarts for updates |
| Backups | 30 days back, copy elsewhere to be built | All to be built, and to be kept outside the home |
| Security | Cloudflare keeps the system up to date | The owner does; a flaw in the backend is inside the home network |
| Who can read | Cloudflare and the account's members | Cloudflare sees the traffic, because TLS ends there; the data stays at home |
| Deployment | From CI | CI cannot reach the computer; it has to fetch new images itself |

It is the better choice if the backend is needed soon, for a few people, or if positions must not be stored with a third party.

## The rewrite in issues

35 points. Each can be merged by itself, because the new code grows beside the old until the last one.

| | Issue | Points |
|---|---|---|
| 1 | Trial deployment: measure CPU time, find the limit of an object, try Cache API, app requests and redirects on workers.dev. Decides whether the rest is done | 2 |
| 2 | Routes, validation, errors and CORS on `Request` and `Response` instead of Fastify, tested with today's route tests | 5 |
| 3 | Account object: schema, migrations, recordings, order of changes | 5 |
| 4 | Directory object: identities, sign-in attempts, sessions, deletion across two objects | 5 |
| 5 | Pieces as gzip and long lists of segments in parts, in `packages/core` and the API, new limit for accounts; before #44 if possible | 2 |
| 6 | Rate limits and the cache of land answers | 3 |
| 7 | Development and tests in the container, compose stack with `workerd`, log check | 5 |
| 8 | Deployment job, configuration without logs, runbook | 3 |
| 9 | Copy of all accounts to another place, and a restore that has been tried | 3 |
| 10 | Remove Fastify, PostgreSQL and the role; update the ADRs | 2 |

## Consequences

- Until this is accepted nothing changes in the backend.
- Queries across accounts, such as "how many recordings are there", are no longer possible in SQL.
- The dependence on one provider is in the shape of the code: an object per account. The open-source runtime limits what that costs.
- Free plans can change. The way back and the copy elsewhere are therefore part of the work, not an extra.
