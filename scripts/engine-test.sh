#!/usr/bin/env bash
# Tests of scripts/engine.sh, and of its use by scripts/dev.sh, scripts/judge-gpx.sh
# and scripts/compose.sh, with stand-ins for docker, podman and getenforce on PATH.
# The stand-in engines log every call; getenforce prints $STUB_SELINUX.
set -uo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
stub() { # DIR NAME: a script in DIR, from stdin
    mkdir -p "$1"
    cat >"$1/$2"
    chmod +x "$1/$2"
}
engine_stub() { # DIR NAME
    stub "$1" "$2" <<'STUB'
#!/usr/bin/env bash
echo "${0##*/} $*" >>"$STUB_LOG"
case "$1" in
image) exit 0 ;; # every image is there
run) cat ;;       # what the container gets on stdin
esac
STUB
}
selinux_stub() { printf '#!/bin/sh\necho "$STUB_SELINUX"\n' | stub "$1" getenforce; }
engine_stub "$T/both" docker
engine_stub "$T/both" podman
engine_stub "$T/podman" podman
mkdir -p "$T/none"
for dir in both podman none; do selinux_stub "$T/$dir"; done
export STUB_LOG="$T/log" STUB_SELINUX=Enforcing
unset MKFA_ENGINE MKFA_LABEL

fail=0
check() {
    if [ "$2" -eq 0 ]; then echo "ok   $1"; else echo "FAIL $1"; fail=$((fail + 1)); fi
}
# Only the stand-ins are on PATH, so that the engines of this host do not count.
settings() { # DIR: what engine.sh sets, or its message and status
    PATH=$T/$1 "$BASH" -c '. "$1"; echo "$ENGINE|${ENGINE_RUN[*]}|$(volume a b)|$(volume a b ro)"' test \
        "$ROOT/scripts/engine.sh" 2>&1 || echo "status $?"
}
keep=
[ "$EUID" = 0 ] || keep=--userns=keep-id

[ "$(STUB_SELINUX=Disabled settings both)" = "docker||a:b|a:b:ro" ]
check "docker when there is docker" $?
[ "$(STUB_SELINUX=Disabled settings podman)" = "podman|$keep|a:b|a:b:ro" ]
check "podman when there is no docker, with the caller's own uid when rootless" $?
[ "$(STUB_SELINUX=Disabled MKFA_ENGINE=podman settings both)" = "podman|$keep|a:b|a:b:ro" ]
check "MKFA_ENGINE chooses the engine" $?
[ "$(settings none)" = "test: needs docker or podman"$'\n'"status 1" ]
check "neither engine is an error" $?

[ "$(settings both)" = "docker||a:b:z|a:b:ro,z" ]
check "SELinux enforcing: the mounts are relabeled, shared" $?
[ "$(STUB_SELINUX=Permissive settings both)" = "docker||a:b|a:b:ro" ]
check "SELinux permissive: no relabeling" $?
rm "$T/both/getenforce"
[ "$(settings both)" = "docker||a:b|a:b:ro" ]
check "no getenforce: no relabeling" $?
selinux_stub "$T/both"
[ "$(MKFA_LABEL=disable settings podman)" = "podman|${keep:+$keep }--security-opt label=disable|a:b|a:b:ro" ]
check "MKFA_LABEL=disable: unconfined instead of relabeled" $?
[ "$(MKFA_LABEL=off settings podman)" = "test: MKFA_LABEL is empty or disable, not off"$'\n'"status 2" ]
check "another MKFA_LABEL is an error" $?

# The scripts, with the stand-in podman first on PATH and the tools of this host after it.
run_line() { grep '^podman run ' "$STUB_LOG"; }
export PATH="$T/podman:$PATH" MKFA_ENGINE=podman
: >"$STUB_LOG"
MKFA_DEV_TIMEOUT=5 "$ROOT/scripts/dev.sh" true </dev/null >/dev/null 2>&1 &&
    [[ "$(run_line)" == "podman run --rm --init --network=none --user $(id -u):$(id -g) ${keep:+$keep }-v $ROOT:$ROOT:z -w $ROOT "* ]]
check "dev.sh mounts the checkout relabeled, with the options of the engine" $?

printf '<gpx/>\n' >"$T/route.gpx"
: >"$STUB_LOG"
[ "$("$ROOT/scripts/judge-gpx.sh" "$T/route.gpx" 2>/dev/null)" = "<gpx/>" ] &&
    [[ "$(run_line)" == *" -v $ROOT:/mkfa:ro,z "*" /dev/stdin" ]] && ! grep -q route.gpx "$STUB_LOG"
check "judge-gpx.sh mounts the checkout read-only and passes the file on stdin, not as a mount" $?

: >"$STUB_LOG"
"$ROOT/scripts/compose.sh" ps </dev/null >/dev/null 2>"$T/err"
[ $? = 1 ] && grep -q "needs docker" "$T/err" && [ ! -s "$STUB_LOG" ]
check "compose.sh refuses podman before it pulls anything" $?

[ "$fail" -eq 0 ]
