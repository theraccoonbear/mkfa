# mkfa: development practices

Read [CONTEXT.md](CONTEXT.md) first. Read the ADRs in [docs/adr/](docs/adr/) that touch the area being changed, and say so when a change contradicts one.

## Change control

**Merging is pre-authorised**, only through `scripts/merge-pr.sh`, when every CI job is green, the branch is up to date with `main`, and `make` and `make test` pass on the exact head. Never admin, auto, squash or rebase merges.

After each merge, check `main`'s CI run. Classify a red run from its log before acting:

- **Code-red** (our code failed to build or test, or unclear): all merging stops, the root cause is fixed, never re-run to get green.
- **Infra-red** (failed before our code ran): re-run once, file the root cause as an issue, keep merging green PRs. A second failure is investigated.

**Also pre-authorised:** pushing feature branches, opening PRs and issues, deleting branches and worktrees whose PRs are merged or closed.

**Needs an explicit go-ahead for the exact action:** pushing to `main`, tags, releases and publishing, repository settings including visibility and secrets, force-pushing or rewriting history, spending money, creating accounts or keys.

## Work

- One issue per change. Branch from `main` as `type/short-description-ISSUENUMBER`. A bug or idea found along the way becomes an issue.
- The plan goes in the issue or PR, with story points and concerns. When something is ambiguous, take the reversible option, record it in an ADR and continue.
- Push after every commit. Open the PR as a draft with `Closes #N`; mark it ready when CI is green.
- Fix only what was asked. Comments only where the reason is not obvious.
- No AI attribution in commits or PRs. Neutral, impersonal wording.
- A change that needs hands-on checking gets the `playtest` label and test steps.

## Testing

- Expected values come from an outside reference (a published dataset, a reference library, a recorded device track), never from recollection or from the code under test.
- Never loosen a tolerance or edit an expected value to make a failing test pass.
- Tests never call live GIS services; they replay recorded responses.
- Every external download is pinned and retried.
- Never commit a real person's route. Fixture tracks are synthetic or on public landmarks.

## Commands

`make`, `make test`, `make format`, `make apk`, `make web`, `make web-test` (browser build), `make stack-test` (backend image and compose stack). Node runs in the pinned container: `scripts/dev.sh CMD`, with `MKFA_DEV_NET=1` for network.

## Done

Tests and docs updated in the same change, PR merged through the script, `main` green.
