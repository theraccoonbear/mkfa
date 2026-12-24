#!/usr/bin/env bash
# Put the live page and the previews of all open pull requests together in
# DIR/site, from the artifacts of the CI job "web" (ADR-1010). Nothing is
# carried over from an earlier run, so the newest run is always complete.
#
# Prints "previews=N:COMMIT ..." for GITHUB_OUTPUT, messages on stderr. Fails
# when there is no build of main, because publishing would remove the live page.
# Nothing from an artifact is executed.
#
# Usage: GITHUB_REPOSITORY=OWNER/NAME scripts/pages-site.sh DIR
set -euo pipefail
[ "$#" -eq 1 ] || { echo "usage: scripts/pages-site.sh DIR" >&2; exit 2; }
repo=${GITHUB_REPOSITORY:?}
dir=$1
[ ! -e "$dir" ] || { echo "pages-site: $dir already exists" >&2; exit 1; }
mkdir -p "$dir/site"
# A failed read ends the run and leaves the site as it is: publishing without a
# preview that exists would remove it.
api() { # ARG...: gh api, tried three times
    local wait
    for wait in 5 20 0; do
        if gh api "$@" >"$dir/reply"; then
            cat "$dir/reply"
            return
        fi
        sleep "$wait"
    done
    echo "pages-site: GitHub did not answer: $*" >&2
    return 1
}
repo_id=$(api "repos/$repo" --jq .id)
[[ $repo_id =~ ^[0-9]+$ ]] || { echo "pages-site: no repository id" >&2; exit 1; }

# ID and commit of the newest build. head_repository_id differs for a fork,
# whatever name its artifact has. Ordered by run, because re-running an older
# run makes a newer artifact.
newest() { # NAME [JQ-CONDITION]
    api --paginate "repos/$repo/actions/artifacts?name=$1&per_page=100" --jq ".artifacts[]
        | select((.expired | not) and .workflow_run.head_repository_id == $repo_id and (${2:-true}))
        | [.workflow_run.id, .id, .workflow_run.head_sha] | @tsv" |
        sort -n -k1,1 -k2,2 | tail -n 1 | cut -f 2,3
}
fetch() { api "repos/$repo/actions/artifacts/$1/zip" >"$dir/artifact.zip"; } # ARTIFACT-ID
place() { # TARGET: unpack what was fetched
    rm -rf "$dir/unpacked"
    unzip -q "$dir/artifact.zip" -d "$dir/unpacked" || return 1
    # A link would publish the file it points to on the runner.
    [ -z "$(find "$dir/unpacked" ! -type f ! -type d)" ] || return 1
    [ -f "$dir/unpacked/index.html" ] || return 1
    mkdir -p "$1"
    cp -R "$dir/unpacked/." "$1/"
}

pulls=$(api --paginate "repos/$repo/pulls?state=open&per_page=100" \
    --jq ".[] | select(.head.repo.id == $repo_id) | .number")
# Any branch of this repository can upload an artifact with this name.
found=$(newest web-main '.workflow_run.head_branch == "main"')
IFS=$'\t' read -r id sha <<<"$found"
[ -n "$id" ] || { echo "pages-site: no build of main; run CI on main" >&2; exit 1; }
fetch "$id"
place "$dir/site" || { echo "pages-site: the build of main is damaged" >&2; exit 1; }
echo "pages-site: main at $sha" >&2

previews=()
for n in $pulls; do
    [[ $n =~ ^[0-9]+$ ]] || exit 1
    found=$(newest "web-pr-$n")
    IFS=$'\t' read -r id sha <<<"$found"
    if [ -z "$id" ]; then
        echo "pages-site: no build of #$n" >&2
        continue
    fi
    fetch "$id"
    if place "$dir/site/pr-$n"; then
        echo "pages-site: #$n at $sha" >&2
        previews+=("$n:$sha")
    else
        rm -rf "$dir/site/pr-$n"
        echo "::warning::the build of #$n is damaged and was left out" >&2
    fi
done
echo "previews=${previews[*]}"
