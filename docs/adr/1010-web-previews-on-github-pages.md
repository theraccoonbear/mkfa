# ADR-1010: The live page and all previews are one GitHub Pages site, assembled again for each publication

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

A change to the app should be viewable from a link, for `main` and for each pull request, without another account, secret or service. GitHub Pages has one site per repository, and a deployment from a workflow replaces all of it. The repository is public, so anyone can open a pull request, and its code must neither run with a token that can write nor be published.

GitHub's documentation, read on 2026-12-24:

- [`workflow_run`](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run) runs on the last commit of the default branch, with a token that may write even when the run before it had none. Running code from that earlier run would be the known mistake.
- In a [concurrency group](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency) one run is active and one waits; a newer run replaces the waiting one.
- `pull_request` workflows do not run while the pull request has a merge conflict.
- A Pages site may have [at most 1 GB](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits). One build has 2 MB.

## Decision

**Build.** `make web` exports the app with Expo for the path in `MKFA_WEB_BASE`: `/mkfa` or `/mkfa/pr-N`. `RouteMap.web.tsx` draws the map with MapLibre GL JS. Its worker is a file beside the page, because Metro cannot bundle it.

**Test.** The CI job `web` opens the built page in headless Chromium, in a container without network access. The requests for the style and its tiles are answered by the test, or made to fail (ADR-1032), so the files tested are the files published. The job then keeps them as an artifact for 90 days, the longest GitHub allows. It belongs to `gate`.

**Publish.** `pages.yml` starts when CI ends. `scripts/pages-site.sh` puts together the newest build of `main` and the newest build of each open pull request, and the result replaces the site.

- *No lost update:* the runs are serialised, and each reads the state of GitHub after it has started instead of adding to an earlier site. A run that is replaced while waiting leaves nothing out, because its replacement starts later and sees more.
- *Closed pull requests* are not in the list, so the next run removes them. `pr-closed.yml` starts one. With a merge conflict it does not run, and the preview stays until the next publication; `gh workflow run pages.yml` starts one by hand.
- *Failed reads* end the run and leave the site as it is.

**What stops a fork.**

1. CI runs code from a pull request with `contents: read` and no secret. For a fork GitHub gives no write token, even if the fork edits the workflow.
2. `pages.yml` runs `main`'s version of itself and of its scripts. It copies files from artifacts, executes none, refuses links, and uses no cache.
3. An artifact counts only if GitHub records this repository as the origin of its commit (`head_repository_id`), whatever its name. The live page also needs the branch `main`.
4. The `github-pages` environment accepts deployments from `main` only, so a workflow on another branch cannot publish.

The jobs that read, deploy and comment have separate tokens. The only values passed from a pull request to a shell are its number and commit, checked to be digits and hexadecimal.

**Failures.** Publishing runs belong to a commit of `main`, so `scripts/merge-pr.sh` does not see them among the checks of the pull request, and an outage of Pages does not block merging. When a deployment fails, the comment on the pull request says so and links the run. When the site cannot be assembled, only the red run in the Actions tab shows it. The comment names the commit that was built, so an outdated preview can be recognised.

Rejected: a `gh-pages` branch, which needs a token that can write to the repository, a change of the Pages setting, and keeps every build in the history; `pull_request_target`, which mixes a write token with events from forks; adding to the site as published, which loses updates.

## Consequences

- A preview appears after all of CI, not only after the job `web`.
- People who can push to this repository are trusted: their previews run scripts on the same origin as the live page. The browser build must not store sign-ins or other private data there while previews share its origin, except recordings (ADR-1059), and that origin must not be listed in `AUTH_REDIRECTS` (ADR-1014).
- After 90 days without a CI run on `main` its artifact is gone, and publishing stops with the old site in place until `gh workflow run ci.yml` makes a new one. A preview that old disappears.
- Without OpenFreeMap the browser build shows the route on a plain background, as the native app does (ADR-1032).
- The browser comes from `chromedp/headless-shell`, pinned by digest, because ADR-1024 needs an image on Docker Hub.
