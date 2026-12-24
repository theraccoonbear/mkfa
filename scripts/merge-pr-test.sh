#!/usr/bin/env bash
# Tests of scripts/merge-pr.sh with a stand-in gh on PATH: argument validation
# and the precondition checks that stop before any check-wait, local build or
# merge, the behind-main decision (git ancestry, in a scratch repo), and that
# any check that is not passing blocks the merge. The stand-in refuses every
# gh call other than "pr view" and, when a test sets them up, "pr checks".
set -uo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
SCRIPT="$ROOT/scripts/merge-pr.sh"
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
mkdir -p "$T/bin"
cat >"$T/bin/gh" <<'STUB'
#!/bin/sh
echo "$*" >>"$STUB_LOG"
if [ "$1 $2" = "pr view" ]; then
    cat "$STUB_JSON"
    exit 0
fi
if [ "$1 $2" = "pr checks" ] && [ -n "${STUB_ALL_CHECKS:-}" ]; then
    cat "$STUB_ALL_CHECKS"
    exit 1
fi
if [ "$1 $2" = "pr checks" ] && [ -n "${STUB_CHECKS_OUT:-}" ]; then
    echo "$STUB_CHECKS_OUT"
    exit 1
fi
echo "stub gh: unexpected call: $*" >&2
exit 99
STUB
chmod +x "$T/bin/gh"
export PATH="$T/bin:$PATH" STUB_LOG="$T/log" STUB_JSON="$T/json"

fail=0
check() {
    if [ "$2" -eq 0 ]; then echo "ok   $1"; else echo "FAIL $1"; fail=$((fail + 1)); fi
}
status() { "$SCRIPT" "$@" </dev/null >"$T/out" 2>&1; echo $?; }
pr() { # STATE DRAFT BASE MERGEABLE
    printf '{"baseRefName":"%s","headRefName":"x","headRefOid":"abc","isDraft":%s,"mergeStateStatus":"CLEAN","mergeable":"%s","state":"%s"}\n' \
        "$3" "$2" "$4" "$1" >"$T/json"
}

: >"$T/log"
[ "$(status)" = 2 ]; check "no argument is a usage error" $?
[ "$(status 1 2)" = 2 ]; check "two arguments are a usage error" $?
[ "$(status abc)" = 2 ]; check "non-numeric argument is a usage error" $?
[ "$(status 0)" = 2 ]; check "zero is a usage error" $?
[ "$(status -5)" = 2 ]; check "negative number is a usage error" $?
[ "$(status --force 5)" = 2 ]; check "unknown option is a usage error" $?
[ ! -s "$T/log" ]; check "usage errors make no gh call" $?

pr MERGED false main MERGEABLE
[ "$(status 7)" = 1 ] && grep -q "not open" "$T/out"; check "closed PR is refused" $?
pr OPEN true main MERGEABLE
[ "$(status 7)" = 1 ] && grep -q "draft" "$T/out"; check "draft PR is refused" $?
pr OPEN false dev MERGEABLE
[ "$(status 7)" = 1 ] && grep -q "not main" "$T/out"; check "non-main base is refused" $?
pr OPEN false main CONFLICTING
[ "$(status 7)" = 1 ] && grep -q "conflicts" "$T/out"; check "conflicting PR is refused" $?
! grep -qv '^pr view' "$T/log"; check "refusals make only pr view calls" $?

# Behind decision from git ancestry: a scratch repo with an origin whose main
# has a commit the PR head lacks. mergeStateStatus is UNSTABLE, as GitHub
# reports while a non-required check fails. The stand-in refuses update-branch
# and pr checks, so the log shows which one the script reached first.
G="$T/repo"
git init -q --bare "$T/origin.git"
git init -q "$G"
git -C "$G" config user.email t@example.invalid
git -C "$G" config user.name t
git -C "$G" remote add origin "$T/origin.git"
git -C "$G" commit -q --allow-empty -m base
git -C "$G" branch -M main
git -C "$G" push -q origin main
git -C "$G" commit -q --allow-empty -m pr-work
git -C "$G" push -q origin HEAD:refs/pull/7/head
git -C "$G" checkout -q -B main HEAD~1
git -C "$G" commit -q --allow-empty -m main-moved
git -C "$G" push -q -f origin main
unstable() {
    printf '{"baseRefName":"main","headRefName":"x","headRefOid":"abc","isDraft":false,"mergeStateStatus":"UNSTABLE","mergeable":"MERGEABLE","state":"OPEN"}\n' >"$T/json"
}
runin() { (cd "$G" && "$SCRIPT" "$@" </dev/null >"$T/out" 2>&1; echo $?); }

unstable
: >"$T/log"
[ "$(runin 7)" = 1 ] && grep -q "update-branch failed" "$T/out" && grep -q '^pr update-branch 7' "$T/log"
check "behind head is updated although mergeStateStatus is UNSTABLE" $?

git -C "$G" push -q -f origin main~0:refs/pull/7/head
: >"$T/log"
[ "$(MERGE_PR_REGISTER_TRIES=1 MERGE_PR_REGISTER_SECS=0 runin 7)" = 1 ] && grep -q "gate check did not pass" "$T/out" && ! grep -q 'update-branch' "$T/log"
check "up-to-date head is not updated" $?

: >"$T/log"
STUB_CHECKS_OUT="no checks reported on the 'x' branch" MERGE_PR_REGISTER_TRIES=3 MERGE_PR_REGISTER_SECS=0 \
    runin 7 >"$T/rc"
[ "$(cat "$T/rc")" = 1 ] && grep -q "no checks registered" "$T/out" &&
    [ "$(grep -c '^pr checks' "$T/log")" = 3 ] && ! grep -q -e --watch "$T/log"
check "checks not yet registered are retried a bounded number of times" $?

printf 'build-test\tpass\t1m\turl\t\nportability (macos-latest)\tfail\t1m\turl\t\n' >"$T/checks"
: >"$T/log"
STUB_ALL_CHECKS="$T/checks" runin --no-local 7 >"$T/rc"
[ "$(cat "$T/rc")" = 1 ] && grep -q "not every check passed" "$T/out" &&
    grep -q "portability (macos-latest) (fail)" "$T/out" && ! grep -q '^pr merge' "$T/log"
check "a failing check blocks the merge" $?

printf 'build-test\tpass\t1m\turl\t\nportability (macos-latest)\tpending\t0\turl\t\n' >"$T/checks"
: >"$T/log"
STUB_ALL_CHECKS="$T/checks" MERGE_PR_ALL_CHECKS_SECS=1 runin --no-local 7 >"$T/rc"
[ "$(cat "$T/rc")" = 1 ] && grep -q "portability (macos-latest) (pending)" "$T/out" && ! grep -q '^pr merge' "$T/log"
check "a check still pending at the timeout blocks the merge" $?

printf 'build-test\tpass\t1m\turl\t\n' >"$T/checks"
: >"$T/log"
STUB_ALL_CHECKS="$T/checks" MERGE_PR_REGISTER_TRIES=1 MERGE_PR_REGISTER_SECS=0 runin --no-local 7 >"$T/rc"
[ "$(cat "$T/rc")" = 1 ] && grep -q "gate check did not pass" "$T/out" && ! grep -q '^pr merge' "$T/log"
check "green checks without the gate check block the merge" $?

printf 'build-test\tpass\t1m\turl\t\ngate\tpass\t1s\turl\t\n' >"$T/checks"
: >"$T/log"
STUB_ALL_CHECKS="$T/checks" runin --no-local 7 >"$T/rc"
grep -q '^pr merge 7 --merge --match-head-commit' "$T/log"
check "green checks with the gate reach the merge, pinned to the head" $?

[ "$fail" -eq 0 ]
