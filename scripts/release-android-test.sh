#!/usr/bin/env bash
# Tests of scripts/release-android.sh with a stand-in gh on PATH. It answers
# reads from the JSON files in $STUB, applying --jq as gh does, and logs the writes.
set -uo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
mkdir -p "$T/bin" "$T/stub"
cat >"$T/bin/gh" <<'STUB'
#!/usr/bin/env bash
if [ "$1" = release ]; then
    echo "$*" >>"$STUB/log"
    [ "$2" != "${STUB_REFUSE:-}" ] || exit 1
    for arg in "$@"; do case $arg in
        *.md) cp "$arg" "$STUB/notes" ;;
        *.apk) cp "$arg" "$STUB/published" ;;
    esac; done
    exit 0
fi
[ "$1" = api ] || exit 99
shift
method=GET path= jq=. fields=
while [ "$#" -gt 0 ]; do
    case $1 in
    --method) method=$2; shift 2 ;;
    --jq) jq=$2; shift 2 ;;
    -f | -F) fields+=" $2"; shift 2 ;;
    *) path=$1; shift ;;
    esac
done
if [ "$method" != GET ]; then
    echo "$method $path$fields" >>"$STUB/log"
    exit 0
fi
case $path in
repos/o/r/actions/workflows/ci.yml/runs\?branch=main\&event=push\&status=success\&*) jq -r "$jq" "$STUB/runs" ;;
repos/o/r/actions/runs/7/artifacts\?name=mkfa-apk) jq -r "$jq" "$STUB/artifacts" ;;
repos/o/r/actions/artifacts/*/zip) id=${path%/zip}; cat "$STUB/${id##*/}.zip" ;;
repos/o/r/commits\?sha=*) jq -r "$jq" "$STUB/commits" ;;
repos/o/r/releases\?*) jq -r "$jq" "$STUB/releases" ;;
*) echo "stub gh: unexpected call: $path" >&2; exit 99 ;;
esac
STUB
printf '#!/bin/sh\n' >"$T/bin/sleep"
chmod +x "$T/bin/gh" "$T/bin/sleep"
export PATH="$T/bin:$PATH" STUB="$T/stub" GITHUB_REPOSITORY=o/r

fail=0
check() {
    if [ "$2" -eq 0 ]; then echo "ok   $1"; else echo "FAIL $1"; fail=$((fail + 1)); fi
}
release() {
    rm -rf "$T/work" "$STUB/published" "$STUB/notes"
    : >"$STUB/log"
    "$ROOT/scripts/release-android.sh" "$T/work" >"$T/out" 2>"$T/err"
    echo $?
}
untouched() { [ ! -s "$STUB/log" ]; }
sha=$(printf '%040d' 7)

echo '{"workflow_runs":[]}' >"$STUB/runs"
[ "$(release)" = 1 ] && untouched && grep -q "no green run" "$T/err"
check "without a green run of main nothing is published" $?

echo "{\"workflow_runs\":[{\"id\":7,\"head_sha\":\"$sha\",\"created_at\":\"2026-12-25T10:00:00Z\"}]}" >"$STUB/runs"
echo '{"artifacts":[{"id":1,"expired":true}]}' >"$STUB/artifacts"
[ "$(release)" = 1 ] && untouched && grep -q "has no app" "$T/err"
check "nor is an expired build" $?

echo '{"artifacts":[{"id":1,"expired":true},{"id":2,"expired":false},{"id":3,"expired":false}]}' >"$STUB/artifacts"
echo '[{"tag_name":"other","id":5}]' >"$STUB/releases"
jq -n '[{commit: {message: "Merge pull request #12 from o/feat/x-1\n\nfeat: a new thing"}},
    {commit: {message: "feat: not a merge (#12)"}},
    {commit: {message: "Merge branch main into feat/x-1"}},
    {commit: {message: "Merge pull request #9 from o/fix/y-2\n\nfix: an old thing\n\nmore"}}]' >"$STUB/commits"
mkdir -p "$T/apk" "$T/link"
echo app >"$T/apk/mkfa-release.apk"
ln -s /etc/hostname "$T/link/mkfa-release.apk"
(cd "$T/link" && zip -qry "$STUB/3.zip" .)
[ "$(release)" = 1 ] && untouched && grep -q "is damaged" "$T/err"
check "a link instead of the app is refused" $?

rm "$STUB/3.zip"
(cd "$T/apk" && zip -qry "$STUB/3.zip" .)
[ "$(release)" = 0 ] && [ "$(cat "$STUB/published")" = app ] && [ "$(wc -l <"$STUB/log")" = 1 ] &&
    grep -q "^release create android-latest .*--target $sha .*--latest" "$STUB/log"
check "the first release is created at the tested commit" $?
grep -q "Built from $sha on 2026-12-25" "$STUB/notes" &&
    grep -q "$(sha256sum "$T/apk/mkfa-release.apk" | cut -d ' ' -f 1)" "$STUB/notes"
check "its text has the commit, the date and the checksum" $?
[ "$(grep '(#' "$STUB/notes")" = $'- feat: a new thing (#12)\n- fix: an old thing (#9)' ]
check "and the merged changes, newest first" $?

echo '[{"tag_name":"other","id":5},{"tag_name":"android-latest","id":6}]' >"$STUB/releases"
[ "$(release)" = 0 ] && [ "$(cat "$STUB/published")" = app ] &&
    [ "$(cut -d ' ' -f 1-2 "$STUB/log")" = $'PATCH repos/o/r/git/refs/tags/android-latest\nrelease upload\nrelease edit' ] &&
    grep -q "sha=$sha force=true" "$STUB/log" && grep -q -- --clobber "$STUB/log"
check "a later build replaces it" $?
[ "$(STUB_REFUSE=upload release)" != 0 ] && ! grep -q '^release edit' "$STUB/log"
check "the text does not name a build that was not uploaded" $?

[ "$fail" -eq 0 ]
