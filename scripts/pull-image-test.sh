#!/usr/bin/env bash
# Tests of scripts/pull-image.sh, and of its use by scripts/dev.sh,
# scripts/android.sh and scripts/compose.sh, with a stand-in docker on PATH, which scripts/engine.sh chooses. The stand-in knows the
# images listed in $STUB_IMAGES, serves pulls from the registries matching
# $STUB_SERVES, refuses the others, and logs every call. sleep only logs.
set -uo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
mkdir -p "$T/bin"
cat >"$T/bin/docker" <<'STUB'
#!/usr/bin/env bash
echo "$*" >>"$STUB_LOG"
case "$1 $2" in
"image inspect") grep -qxF -- "$3" "$STUB_IMAGES" ;;
"pull -q")
    if [[ $3 =~ ^($STUB_SERVES)/ ]]; then
        echo "$3" | tee -a "$STUB_IMAGES"
    else
        echo "Error response from daemon: error from registry: Data limit exceeded" >&2
        exit 1
    fi
    ;;
"build --build-arg") ;;
"run --rm") echo "node=${MKFA_NODE_IMAGE:-} postgis=${MKFA_POSTGIS_IMAGE:-}" ;;
*)
    echo "stub docker: unexpected call: $*" >&2
    exit 99
    ;;
esac
STUB
cat >"$T/bin/sleep" <<'STUB'
#!/bin/sh
echo "sleep $*" >>"$STUB_LOG"
STUB
chmod +x "$T/bin/docker" "$T/bin/sleep"
export PATH="$T/bin:$PATH" STUB_LOG="$T/log" STUB_IMAGES="$T/images" STUB_SERVES=

unset MKFA_DEV_TIMEOUT
fail=0
check() {
    if [ "$2" -eq 0 ]; then echo "ok   $1"; else echo "FAIL $1"; fail=$((fail + 1)); fi
}
fresh() { : >"$STUB_LOG"; : >"$STUB_IMAGES"; }
status() { "$ROOT/scripts/$1" "${@:2}" </dev/null >"$T/out" 2>"$T/err"; echo $?; }
calls() { grep -E "^(pull|sleep)" "$STUB_LOG"; }

D=sha256:$(printf '%064d' 7)
ECR=public.ecr.aws/docker/library/x@$D
GCR=mirror.gcr.io/library/x@$D
HUB=docker.io/library/x@$D

fresh
[ "$(status pull-image.sh)" = 2 ]; check "no argument is a usage error" $?
[ "$(status pull-image.sh library/x:1)" = 2 ]; check "a tag without a digest is refused" $?
[ "$(status pull-image.sh library/x@sha256:12)" = 2 ]; check "a short digest is refused" $?
[ "$(status pull-image.sh "ghcr.io/a/b@$D")" = 2 ]; check "an unknown registry is refused" $?
[ "$(status pull-image.sh "x@$D")" = 2 ]; check "a name without library/ is refused" $?
[ ! -s "$STUB_LOG" ]; check "usage errors do not call docker" $?

fresh
[ "$(STUB_SERVES='.*' status pull-image.sh "$ECR")" = 0 ] && [ "$(cat "$T/out")" = "$ECR" ] &&
    [ "$(calls)" = "sleep 0"$'\n'"pull -q $ECR" ]
check "the first registry serves the image" $?

for ref in "$ECR" "$GCR" "$HUB" "library/x@$D"; do
    fresh
    [ "$(STUB_SERVES='mirror.gcr.io|docker.io' status pull-image.sh "$ref")" = 0 ] && [ "$(cat "$T/out")" = "$GCR" ] &&
        [ "$(calls)" = "sleep 0"$'\n'"pull -q $ECR"$'\n'"pull -q $GCR" ]
    check "a refusal by the first registry moves on at once: ${ref%@*}" $?
done

fresh
[ "$(status pull-image.sh "$ECR")" = 1 ] && [ ! -s "$T/out" ] && grep -q "every registry refused" "$T/err"
check "refusal by every registry fails" $?
round="pull -q $ECR"$'\n'"pull -q $GCR"$'\n'"pull -q $HUB"
[ "$(calls)" = "sleep 0"$'\n'"$round"$'\n'"sleep 10"$'\n'"$round"$'\n'"sleep 30"$'\n'"$round"$'\n'"sleep 60"$'\n'"$round" ]
check "after four rounds" $?

for ref in "$ECR" "$GCR" "$HUB"; do
    fresh
    echo "$ref" >"$STUB_IMAGES"
    [ "$(status pull-image.sh "$ECR")" = 0 ] && [ "$(cat "$T/out")" = "$ref" ] && [ -z "$(calls)" ]
    check "an image already present is not pulled: ${ref%@*}" $?
done

fresh
[ "$(STUB_SERVES='docker.io' status pull-image.sh "a/b@$D")" = 0 ] && [ "$(cat "$T/out")" = "docker.io/a/b@$D" ] &&
    ! grep -q public.ecr.aws "$STUB_LOG"
check "ECR Public is not asked for an image that is not official" $?

node=mirror.gcr.io/library/node@$(sed 's/.*@//' "$ROOT/node.ref")
fresh
[ "$(STUB_SERVES=mirror.gcr.io status dev.sh true)" = 0 ] && grep -q "^run .* $node timeout 900 true$" "$STUB_LOG"
check "dev.sh runs the image under the name that was served" $?
fresh
[ "$(status dev.sh true)" = 1 ] && ! grep -q '^run' "$STUB_LOG"
check "dev.sh runs nothing without the image" $?

gradle=mirror.gcr.io/library/gradle@$(sed 's/.*@//' "$ROOT/docker/android/gradle.ref")
fresh
[ "$(STUB_SERVES=mirror.gcr.io status android.sh true)" = 0 ] &&
    grep -q "^build --build-arg NODE_IMAGE=$node --build-arg GRADLE_IMAGE=$gradle " "$STUB_LOG"
check "android.sh builds from the names that were served" $?
fresh
[ "$(status android.sh true)" = 1 ] && ! grep -qE '^(build|run)' "$STUB_LOG"
check "android.sh builds nothing without the images" $?

fresh
[ "$(STUB_SERVES=mirror.gcr.io status compose.sh up --build)" = 0 ] &&
    grep -q '^run .* mirror.gcr.io/library/docker@sha256:[0-9a-f]* docker compose up --build$' "$STUB_LOG" &&
    grep -q "^node=$node postgis=mirror.gcr.io/postgis/postgis@sha256:[0-9a-f]\{64\}$" "$T/out"
check "compose.sh up obtains the images of compose.yaml" $?
fresh
[ "$(STUB_SERVES=mirror.gcr.io status compose.sh ps)" = 0 ] && [ "$(grep -c '^pull' "$STUB_LOG")" = 2 ]
check "compose.sh ps needs only the image it runs in" $?
fresh
[ "$(STUB_SERVES=public.ecr.aws status compose.sh up)" = 1 ] && ! grep -q '^run' "$STUB_LOG"
check "compose.sh up runs nothing without PostGIS" $?

[ "$fail" -eq 0 ]
