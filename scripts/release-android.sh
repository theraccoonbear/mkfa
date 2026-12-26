#!/usr/bin/env bash
# Publish the Android app of the newest green CI run of main as the one release
# "android-latest" (ADR-1106). The run is looked up here and not taken from the
# event, so a late start never puts an older build over a newer one. Each step can
# be repeated. The APK is copied and never executed.
#
# Usage: GITHUB_REPOSITORY=OWNER/NAME scripts/release-android.sh DIR
set -euo pipefail
[ "$#" -eq 1 ] || { echo "usage: scripts/release-android.sh DIR" >&2; exit 2; }
repo=${GITHUB_REPOSITORY:?}
dir=$1
tag=android-latest
title='Latest Android build'
[ ! -e "$dir" ] || { echo "release-android: $dir already exists" >&2; exit 1; }
mkdir -p "$dir"
api() { # ARG...: gh api, tried three times
    local wait
    for wait in 5 20 0; do
        if gh api "$@" >"$dir/reply"; then
            cat "$dir/reply"
            return
        fi
        sleep "$wait"
    done
    echo "release-android: GitHub did not answer: $*" >&2
    return 1
}

found=$(api "repos/$repo/actions/workflows/ci.yml/runs?branch=main&event=push&status=success&per_page=1" \
    --jq '.workflow_runs[] | [.id, .head_sha, .created_at[:10]] | @tsv')
IFS=$'\t' read -r run sha date <<<"$found"
[[ $run =~ ^[0-9]+$ && $sha =~ ^[0-9a-f]{40}$ ]] || { echo "release-android: no green run of main" >&2; exit 1; }
artifact=$(api "repos/$repo/actions/runs/$run/artifacts?name=mkfa-apk" \
    --jq '[.artifacts[] | select(.expired | not)] | max_by(.id) | .id // empty')
[[ $artifact =~ ^[0-9]+$ ]] || { echo "release-android: run $run has no app" >&2; exit 1; }
api "repos/$repo/actions/artifacts/$artifact/zip" >"$dir/artifact.zip"
unzip -q "$dir/artifact.zip" -d "$dir/unpacked"
# A link would publish the file it points to on the runner.
if [ -L "$dir/unpacked/mkfa-release.apk" ] || [ ! -s "$dir/unpacked/mkfa-release.apk" ]; then
    echo "release-android: the app of run $run is damaged" >&2
    exit 1
fi
mv "$dir/unpacked/mkfa-release.apk" "$dir/mkfa.apk"
sum=$(sha256sum "$dir/mkfa.apk" | cut -d ' ' -f 1)
changes=$(api "repos/$repo/commits?sha=$sha&per_page=100" --jq '[.[].commit.message
    | capture("^Merge pull request #(?<n>[0-9]+) [^\n]*\n\n(?<title>[^\n]+)")
    | "- \(.title) (#\(.n))"][:10][]')
cat >"$dir/notes.md" <<NOTES
Download **mkfa.apk** below on an arm64 Android phone and open it. Android asks to allow installing from this source.

**To update, do not uninstall the app.** Stop a running recording, then open the new file: it installs over the app and keeps the recordings. Uninstalling deletes them, unless you choose to keep the app's data when Android asks. To be safe, share the raw data of a recording first.

This is a test build, replaced whenever \`main\` passes all its checks. It is signed with a publicly known key, so install it only from this page.

- Built from $sha on $date
- SHA-256: \`$sum\`

**Last changes**

$changes
NOTES

release=$(api "repos/$repo/releases?per_page=100" --jq ".[] | select(.tag_name == \"$tag\") | .id")
if [ -z "$release" ]; then
    gh release create "$tag" "$dir/mkfa.apk" --repo "$repo" --target "$sha" --title "$title" \
        --notes-file "$dir/notes.md" --latest
else
    api "repos/$repo/git/refs/tags/$tag" --method PATCH -f "sha=$sha" -F force=true >/dev/null
    gh release upload "$tag" "$dir/mkfa.apk" --repo "$repo" --clobber
    gh release edit "$tag" --repo "$repo" --title "$title" --notes-file "$dir/notes.md" --latest
fi
echo "release-android: published $sha"
