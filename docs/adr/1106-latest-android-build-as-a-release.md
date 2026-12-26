# ADR-1106: The latest Android build is one public release that is replaced

- **Status:** Accepted
- **Date:** 2026-12-25

## Context

Each Android build is an artifact of a CI run. Its link changes, needs a GitHub login, gives a zip and expires after 14 days (#106). People who test the app need one address that stays. Publishing releases needs the owner's go-ahead, which was given on 2026-12-25 for this one, replaced automatically.

## Decision

**One release,** `android-latest`, "Latest Android build". <https://github.com/theraccoonbear/mkfa/releases/latest> leads to it, and `/releases/latest/download/mkfa.apk` to the file. `release.yml` starts when CI ends and runs `scripts/release-android.sh`.

- **Which build:** the newest run of CI for a push to `main` in which every job passed. The script looks it up itself, and the runs are serialised, so an older build never replaces a newer one. Pull requests and forks cannot get there: only a push to this repository's `main` counts.
- **The same file:** the APK that CI kept is copied, not built again, and never executed.
- **The text** names the commit, the date, the SHA-256 and the last ten merged changes.
- **The tag** `android-latest` moves with the build. It is the only tag that does, and it is no version.
- **Order:** tag, file, text. When a step fails the run is red, and the next run repeats all of them.

The job has a token that may write to the repository's contents, which a release needs. The ruleset on `main` still refuses a push with it. It runs `main`'s version of the workflow and the script, as `pages.yml` does (ADR-1010).

Rejected: a release for each build, which would bury the newest among dozens; the APK on the Pages site, which has no place for the text and would be uploaded again for every preview.

## Consequences

- Older builds are not kept beyond the artifacts of their runs. Versions with a number come later, and each needs a go-ahead.
- The builds are signed with the public debug key (ADR-1004), so anybody could sign an app that installs over this one. The text says to install only from that page. With a key of our own the app has to be removed and installed once, and the recordings exported before.
- While the file is replaced, the download fails for some seconds.
