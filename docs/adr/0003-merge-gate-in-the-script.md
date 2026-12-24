# ADR-0003: The merge gate lives in the merge script, not in repository settings

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

Merging is pre-authorised, so the gate must hold without a person watching. GitHub's required checks depend on branch protection, a repository setting.

## Decision

`scripts/merge-pr.sh`, ported from QBooster, is the only way to merge. It requires every check on the exact head to pass and a check named `gate` to be among them, then runs `make` and `make test` on that head.

## Consequences

The rule is versioned and tested with the code. GitHub itself does not stop a merge made another way.
