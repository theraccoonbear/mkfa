#!/usr/bin/env bash
# Run a command in the pinned dev container (node.ref) with this checkout at
# the same path, as the calling user, with stdin from /dev/null.
#
# Usage: scripts/dev.sh CMD...
#   MKFA_DEV_NET=1      give the container network access (npm install)
#   MKFA_DEV_TIMEOUT=N  seconds CMD may run (default 900)
set -eu
[ "$#" -gt 0 ] || { echo "usage: scripts/dev.sh CMD..." >&2; exit 2; }
ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
IMAGE=$(cat "$ROOT/node.ref")
LIMIT=${MKFA_DEV_TIMEOUT:-900}
if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
    for wait in 0 10 30 60; do
        sleep "$wait"
        if docker pull -q "$IMAGE" >&2; then break; fi
    done
fi
net=--network=none
[ "${MKFA_DEV_NET:-}" != 1 ] || net=--network=bridge
mkdir -p "$ROOT/build/home"
# timeout runs inside the container: killing the client would leave it running
exec docker run --rm --init "$net" --user "$(id -u):$(id -g)" \
    -v "$ROOT:$ROOT" -w "$ROOT" -e HOME="$ROOT/build/home" -e CI="${CI:-}" \
    "$IMAGE" timeout "$LIMIT" "$@" </dev/null
