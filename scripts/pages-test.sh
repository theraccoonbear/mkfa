#!/usr/bin/env bash
# Tests of scripts/pages-site.sh and scripts/pages-comment.sh with a stand-in
# gh on PATH. It answers reads from the JSON files in $STUB, applying --jq as
# gh does, and logs the writes.
set -uo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
mkdir -p "$T/bin" "$T/stub"
cat >"$T/bin/gh" <<'STUB'
#!/usr/bin/env bash
[ "$1" = api ] || exit 99
shift
method=GET path= jq=. body=
while [ "$#" -gt 0 ]; do
    case $1 in
    --paginate) shift ;;
    --method) method=$2; shift 2 ;;
    --jq) jq=$2; shift 2 ;;
    -f) body=$2; shift 2 ;;
    *) path=$1; shift ;;
    esac
done
if [ "$method" != GET ]; then
    printf '%s %s %s\n' "$method" "$path" "$body" >>"$STUB/log"
    exit "${STUB_WRITE_STATUS:-0}"
fi
case $path in
repos/o/r) echo '{"id":1}' | jq -r "$jq" ;;
repos/o/r/pulls\?*) jq -r "$jq" "$STUB/pulls" ;;
repos/o/r/actions/artifacts\?name=*)
    name=${path#*name=}
    jq --arg name "${name%%&*}" '.artifacts |= map(select(.name == $name))' "$STUB/artifacts" | jq -r "$jq" ;;
repos/o/r/actions/artifacts/*/zip) id=${path%/zip}; cat "$STUB/${id##*/}.zip" ;;
repos/o/r/issues/*/comments\?*) jq -r "$jq" "$STUB/comments" ;;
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
commit() { printf '%040d' "$1"; }
build() { # ID: an artifact whose page says which one it is
    mkdir -p "$T/build$1"
    echo "build $1" >"$T/build$1/index.html"
    (cd "$T/build$1" && zip -qry "$STUB/$1.zip" .)
}
artifacts=
artifact() { # ID NAME RUN HEAD-REPOSITORY HEAD-BRANCH EXPIRED
    artifacts+="${artifacts:+,}{\"id\":$1,\"name\":\"$2\",\"expired\":$6,\"workflow_run\":{\"id\":$3,
        \"head_repository_id\":$4,\"head_branch\":\"$5\",\"head_sha\":\"$(commit "$1")\"}}"
    echo "{\"artifacts\":[$artifacts]}" >"$STUB/artifacts"
}
site() { rm -rf "$T/pages"; "$ROOT/scripts/pages-site.sh" "$T/pages" >"$T/out" 2>"$T/err"; echo $?; }
page() { cat "$T/pages/site/${1:-}index.html" 2>/dev/null; }

# Pull requests of this repository, of a fork, and of a deleted fork.
echo '[{"number":12,"head":{"repo":{"id":1}}},{"number":13,"head":{"repo":{"id":2}}},
    {"number":14,"head":{"repo":null}},{"number":15,"head":{"repo":{"id":1}}},
    {"number":16,"head":{"repo":{"id":1}}}]' >"$STUB/pulls"

for id in 101 102 103 104 105 106 107 108; do build "$id"; done
artifact 101 web-main 9 2 main false
[ "$(site)" = 1 ] && grep -q "no build of main" "$T/err"
check "a fork's build of its own main is not the live page" $?
artifact 102 web-main 8 1 feat/x-1 false
[ "$(site)" = 1 ]; check "nor is one from another branch" $?
artifact 103 web-main 7 1 main true
[ "$(site)" = 1 ]; check "an expired build is not used" $?

artifact 104 web-main 6 1 main false
artifact 105 web-main 5 1 main false
artifact 106 web-pr-12 6 1 feat/x-1 false
artifact 107 web-pr-12 9 2 feat/x-1 false
artifact 108 web-pr-13 9 2 feat/y-1 false
[ "$(site)" = 0 ] && [ "$(page)" = "build 104" ]
check "the live page is the newest run of main, not the newest artifact" $?
[ "$(page pr-12/)" = "build 106" ]; check "a fork cannot replace a preview" $?
[ ! -e "$T/pages/site/pr-13" ] && [ ! -e "$T/pages/site/pr-14" ]; check "a fork gets no preview" $?
[ ! -e "$T/pages/site/pr-15" ] && grep -q "no build of #15" "$T/err"
check "a pull request without a build does not stop the others" $?
[ "$(cat "$T/out")" = "previews=12:$(commit 106)" ]; check "the previews are reported" $?

mkdir -p "$T/build109"
echo page >"$T/build109/index.html"
ln -s /etc/hostname "$T/build109/link"
build109=$(cd "$T/build109" && zip -qry "$STUB/109.zip" . && echo ok)
artifact 109 web-pr-16 9 1 feat/z-1 false
[ "$build109" = ok ] && [ "$(site)" = 0 ] && [ ! -e "$T/pages/site/pr-16" ] && grep -q "#16 is damaged" "$T/err"
check "a build with a link is left out" $?
[ "$(page pr-12/)" = "build 106" ]; check "and the others stay" $?
mv "$STUB/106.zip" "$STUB/away"
[ "$(site)" = 1 ] && [ ! -s "$T/out" ]; check "a failed download ends the run instead of dropping a preview" $?
mv "$STUB/away" "$STUB/106.zip"
echo '[]' >"$STUB/pulls"
[ "$(site)" = 0 ] && [ ! -e "$T/pages/site/pr-12" ] && [ "$(cat "$T/out")" = "previews=" ]
check "a closed pull request has no preview" $?

comment() { : >"$STUB/log"; "$ROOT/scripts/pages-comment.sh" "$@" >/dev/null 2>&1; echo $?; }
sha=$(commit 7)
ours() { # BODY
    jq -n --arg body "$1" '[{id: 1, user: {login: "someone"}, body: "<!-- web-preview --> mine"},
        {id: 2, user: {login: "github-actions[bot]"}, body: $body}]' >"$STUB/comments"
}
ours "an unrelated comment"
[ "$(comment success http://run "12:$sha")" = 0 ] &&
    grep -q '^POST repos/o/r/issues/12/comments body=<!-- web-preview -->' "$STUB/log" &&
    grep -q 'https://o.github.io/r/pr-12/' "$STUB/log" && grep -q "Built from $sha " "$STUB/log"
check "the first comment has the link and the commit" $?
ours "$(sed -e '1s/.*body=//' "$STUB/log")"
[ "$(comment success http://run "12:$sha")" = 0 ] && [ ! -s "$STUB/log" ]
check "a published commit is not reported again" $?
[ "$(comment failure http://run "12:$sha")" = 0 ] && [ ! -s "$STUB/log" ]
check "a later failure does not concern it" $?
[ "$(comment failure http://run "12:$(commit 8)")" = 0 ] && [ "$(grep -c '^P[AO]' "$STUB/log")" = 1 ] &&
    grep -q '^PATCH repos/o/r/issues/comments/2 ' "$STUB/log" && grep -q "$(commit 8) failed: http://run" "$STUB/log"
check "a failure edits the same comment and links the run" $?
ours "$(sed -e '1s/.*body=//' "$STUB/log")"
[ "$(comment success http://run "12:$(commit 8)")" = 0 ] && grep -q '^PATCH .*/2 ' "$STUB/log"
check "success after a failure edits it again" $?
[ "$(comment success http://run '12:$(id)')" = 2 ] && [ ! -s "$STUB/log" ]; check "a malformed commit is refused" $?
[ "$(STUB_WRITE_STATUS=1 comment success http://run "12:$sha" "15:$sha")" = 1 ] && [ "$(grep -c '^P[AO]' "$STUB/log")" = 2 ]
check "one refused comment does not stop the next" $?

[ "$fail" -eq 0 ]
