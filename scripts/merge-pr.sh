#!/usr/bin/env bash
# Merge a pull request safely, and do nothing else.
#
# Usage: scripts/merge-pr.sh [--no-local] N
#   N            pull request number (positive integer)
#   --no-local   skip the local verification of step 5 (CI checks still gate)
#
# Steps, stopping at the first failure with a non-zero exit:
#   1. one argument N, a positive integer
#   2. the PR is OPEN, not a draft, based on main, and not CONFLICTING
#   3. fetch origin main and refs/pull/N/head; the branch is behind main when
#      "git merge-base --is-ancestor origin/main HEAD" fails (git ancestry,
#      not mergeStateStatus, which reads UNSTABLE instead of BEHIND while any
#      check fails). If behind: gh pr update-branch (merge
#      commit), then wait for the new head and recompute
#   4. wait for checks to register on the head (every 15s, 20 tries, then
#      fail; MERGE_PR_REGISTER_SECS/_TRIES override), then wait for every
#      check (gh pr checks --watch, timeout 1800, MERGE_PR_ALL_CHECKS_SECS
#      overrides). Any check that failed, was cancelled or is still pending
#      blocks the merge, and so does a missing "gate" check: the script, not
#      a repository setting, decides what is required
#   5. verify that exact head SHA in a throwaway worktree under build/merge-pr/N:
#      make (any "warning:" fails) and make test, each under
#      timeout 900 with stdin from /dev/null; the worktree is always removed
#   5b. fetch again: if main moved meanwhile, go back to step 3 (at most 3
#      updates in all, then fail)
#   6. gh pr merge --merge --match-head-commit SHA: a push after verification
#      makes the merge fail instead of merging unverified code
#   7. confirm the PR state and print the merge commit
#   8. tidy locally: fast-forward a clean main checkout; remove a clean local
#      worktree holding the PR branch, then git branch -d (safe form) it
#
# Guarantees: never force-pushes, never pushes, never rewrites history, never
# changes repository settings; never passes --admin, --auto, --squash, --rebase
# or --delete-branch; never touches remote branches. Needs only git, gh, make
# and coreutils.
set -eu

usage() {
    echo "usage: scripts/merge-pr.sh [--no-local] N" >&2
    exit 2
}
die() {
    echo "merge-pr: $*" >&2
    exit 1
}

local_check=1
n=
for a in "$@"; do
    case $a in
        --no-local) local_check=0 ;;
        -*) usage ;;
        *) [ -z "$n" ] || usage; n=$a ;;
    esac
done
[ -n "$n" ] || usage
case $n in
    *[!0-9]* | 0*) usage ;;
esac

root=$(git rev-parse --show-toplevel)
git_() { git -C "$root" "$@"; }
field() { # JSON-FIELD: print a top-level string/bool field of $info
    printf '%s' "$info" | sed -n "s/.*\"$1\":\"\{0,1\}\([^\",}]*\)\"\{0,1\}.*/\1/p" | head -n 1
}
view() {
    timeout 60 gh pr view "$n" --json "$1" </dev/null
}
read_info() {
    info=$(view state,isDraft,baseRefName,headRefName,headRefOid,mergeable,mergeStateStatus) ||
        die "cannot read PR #$n"
}

read_info
[ "$(field state)" = OPEN ] || die "PR #$n is not open (state $(field state))"
[ "$(field isDraft)" = false ] || die "PR #$n is a draft"
[ "$(field baseRefName)" = main ] || die "PR #$n is based on $(field baseRefName), not main"
[ "$(field mergeable)" != CONFLICTING ] || die "PR #$n has merge conflicts"
branch=$(field headRefName)

max_updates=3
updates=0
sha=
fetch_head() { # fetch origin main and the PR head; set sha to the PR head
    git_ fetch origin main </dev/null >/dev/null 2>&1 || die "cannot fetch origin main"
    git_ fetch origin "refs/pull/$n/head" </dev/null >/dev/null 2>&1 || die "cannot fetch refs/pull/$n/head"
    sha=$(git_ rev-parse FETCH_HEAD)
}
is_behind() { ! git_ merge-base --is-ancestor origin/main "$sha"; }
update_branch() {
    [ "$updates" -lt "$max_updates" ] || die "branch still behind main after $max_updates updates"
    updates=$((updates + 1))
    echo "merge-pr: branch is behind main; updating with a merge commit (update $updates of $max_updates)"
    old=$sha
    timeout 120 gh pr update-branch "$n" </dev/null || die "update-branch failed"
    i=0
    while [ "$i" -lt 30 ]; do
        fetch_head
        [ "$sha" != "$old" ] && break
        i=$((i + 1))
        sleep 2
    done
    [ "$sha" != "$old" ] || die "head did not change after update-branch"
}

reg_tries=${MERGE_PR_REGISTER_TRIES:-20}
reg_secs=${MERGE_PR_REGISTER_SECS:-15}
wait_registered() { # a fresh head has no checks until GitHub registers them
    i=0
    while :; do
        out=$(timeout 60 gh pr checks "$n" </dev/null 2>&1 || true)
        case $out in *"no checks reported"*) ;; *) return 0 ;; esac
        i=$((i + 1))
        [ "$i" -lt "$reg_tries" ] || die "no checks registered on the head after $reg_tries tries of ${reg_secs}s"
        echo "merge-pr: no checks reported yet; waiting ${reg_secs}s ($i of $reg_tries)"
        sleep "$reg_secs"
    done
}

all_secs=${MERGE_PR_ALL_CHECKS_SECS:-1800}
wait_all_checks() { # every check on the head must pass, "gate" among them
    echo "merge-pr: waiting for all checks"
    i=0
    while :; do
        timeout "$all_secs" gh pr checks "$n" --watch </dev/null >/dev/null 2>&1 || true
        out=$(timeout 60 gh pr checks "$n" </dev/null 2>&1 || true)
        bad=$(printf '%s\n' "$out" | awk -F '\t' 'NF >= 2 && $2 != "pass" && $2 != "skipping" { print "  " $1 " (" $2 ")" }')
        gate=$(printf '%s\n' "$out" | awk -F '\t' '$1 == "gate" && $2 == "pass"')
        # the gate job registers only after the jobs it needs
        if [ -n "$bad" ] || [ -n "$gate" ] || [ "$i" -ge "$reg_tries" ]; then break; fi
        i=$((i + 1))
        sleep "$reg_secs"
    done
    printf '%s\n' "$out"
    if [ -n "$bad" ]; then
        printf 'merge-pr: checks not passing:\n%s\n' "$bad" >&2
        die "not every check passed"
    fi
    [ -n "$gate" ] || die "the gate check did not pass"
}

wt=
cleanup() {
    if [ -n "$wt" ] && [ -d "$wt" ]; then
        git_ worktree remove --force "$wt" >/dev/null 2>&1 || true
    fi
}
trap cleanup EXIT

verify_local() {
    wt="$root/build/merge-pr/$n"
    mkdir -p "$root/build/merge-pr"
    [ ! -e "$wt" ] || die "$wt already exists"
    git_ worktree add --detach "$wt" "$sha" </dev/null >/dev/null 2>&1 || die "cannot create worktree $wt"
    log=$(mktemp)
    trap 'rm -f "$log"; cleanup' EXIT
    echo "merge-pr: make"
    (timeout 900 make -C "$wt" </dev/null >"$log" 2>&1) || { tail -n 30 "$log"; die "make failed"; }
    if grep -n "warning:" "$log" | head -n 20 | grep .; then die "make printed warnings"; fi
    for t in test; do
        echo "merge-pr: make $t"
        (timeout 900 make -C "$wt" "$t" </dev/null >"$log" 2>&1) || { tail -n 30 "$log"; die "make $t failed"; }
        tail -n 3 "$log"
    done
    cleanup
    wt=
}

# Bring the head up to date, check it, and re-check just before merging: if
# main moved while waiting, update again (bounded by max_updates).
while :; do
    fetch_head
    if is_behind; then update_branch; fi
    echo "merge-pr: PR #$n head $sha"

    wait_registered
    wait_all_checks

    if [ "$local_check" -eq 1 ]; then verify_local; fi

    checked=$sha
    fetch_head
    [ "$sha" = "$checked" ] || die "head changed from $checked to $sha during verification"
    is_behind || break
    echo "merge-pr: main moved while waiting; updating again"
done

echo "merge-pr: merging #$n at $sha"
timeout 120 gh pr merge "$n" --merge --match-head-commit "$sha" </dev/null || die "merge failed"

res=$(view state,mergeCommit) || die "cannot confirm merge"
info=$res
[ "$(field state)" = MERGED ] || die "PR #$n is not MERGED after merge (state $(field state))"
echo "merge-pr: merged; merge commit $(printf '%s' "$res" | sed -n 's/.*"oid":"\([^"]*\)".*/\1/p' | head -n 1)"

# Tidy up locally; failures here are warnings only.
main_wt=$(git_ worktree list --porcelain | sed -n '1s/^worktree //p')
if [ "$(git -C "$main_wt" symbolic-ref --short -q HEAD || true)" = main ] &&
    [ -z "$(git -C "$main_wt" status --porcelain --untracked-files=no)" ]; then
    timeout 120 git -C "$main_wt" pull --ff-only </dev/null || echo "merge-pr: warning: could not fast-forward main" >&2
fi
holder=$(git_ worktree list --porcelain | awk -v b="refs/heads/$branch" '
    $1 == "worktree" { p = substr($0, 10) }
    $1 == "branch" && $2 == b { print p; exit }')
if [ -n "$holder" ] && [ "$holder" != "$main_wt" ]; then
    if [ -z "$(git -C "$holder" status --porcelain --untracked-files=no)" ]; then
        git_ worktree remove "$holder" || echo "merge-pr: warning: could not remove worktree $holder" >&2
    else
        echo "merge-pr: worktree $holder is not clean; left in place" >&2
    fi
fi
if git_ show-ref --verify --quiet "refs/heads/$branch"; then
    git_ branch -d "$branch" || echo "merge-pr: warning: could not delete local branch $branch" >&2
fi
echo "merge-pr: done"
