# ADR-0003: The merge gate lives in the merge script, not in repository settings

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

Merging is pre-authorised, so the gate must hold without a person watching. GitHub's required checks depend on branch protection, a repository setting.

## Decision

`scripts/merge-pr.sh`, ported from QBooster, is the only way to merge. It requires every check on the exact head to pass and a check named `gate` to be among them, then runs `make` and `make test` on that head.

## Consequences

The rule is versioned and tested with the code.

Since 2026-12-25 a ruleset on `main` backs it up: GitHub requires a pull request and a passing `gate`, refuses force-pushes and deletion, and lets nobody bypass this. It does not require the branch to be up to date with `main`, and it does not run `make` and `make test` on the head. Only the script does that, so it remains the way to merge.
