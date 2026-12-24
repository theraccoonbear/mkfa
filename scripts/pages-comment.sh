#!/usr/bin/env bash
# Say in one comment per pull request where its preview is, or that publishing
# failed (ADR-1010). An existing comment is edited, and left alone when it
# already reports the same commit as published.
#
# Usage: GITHUB_REPOSITORY=OWNER/NAME scripts/pages-comment.sh RESULT RUN_URL N:COMMIT...
#   RESULT   result of the deployment job; anything but "success" is a failure
set -euo pipefail
[ "$#" -ge 2 ] || { echo "usage: scripts/pages-comment.sh RESULT RUN_URL N:COMMIT..." >&2; exit 2; }
repo=${GITHUB_REPOSITORY:?}
result=$1 run=$2
shift 2
marker='<!-- web-preview -->'

failed=0
comment() { # N COMMIT
    local url="https://${repo%%/*}.github.io/${repo#*/}/pr-$1/" published body found id
    published="$marker
Web preview: $url

Built from $2 with a made-up route. It is removed after the pull request is closed."
    found=$(gh api --paginate "repos/$repo/issues/$1/comments?per_page=100" --jq ".[]
        | select(.user.login == \"github-actions[bot]\" and (.body | startswith(\"$marker\")))
        | [.id, (.body | contains(\"Built from $2 \"))] | @tsv" | head -n 1) || return 1
    [ "${found#*$'\t'}" != true ] || return 0
    body=$published
    [ "$result" = success ] || body="$marker
Publishing the web preview of $2 failed: $run

$url is missing or shows an older build. The next run tries again."
    id=${found%%$'\t'*}
    if [ -n "$id" ]; then
        gh api --method PATCH "repos/$repo/issues/comments/$id" -f body="$body" >/dev/null
    else
        gh api --method POST "repos/$repo/issues/$1/comments" -f body="$body" >/dev/null
    fi
}
for preview in "$@"; do
    [[ $preview =~ ^([0-9]+):([0-9a-f]{40})$ ]] || { echo "pages-comment: bad argument" >&2; exit 2; }
    n=${BASH_REMATCH[1]}
    comment "$n" "${BASH_REMATCH[2]}" || { echo "pages-comment: cannot comment on #$n" >&2; failed=1; }
done
exit "$failed"
