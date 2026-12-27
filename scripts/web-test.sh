#!/usr/bin/env bash
# Open the page in build/web in a real browser and check it: see
# apps/mobile/web-test/page.ts. The browser and the test share a container
# network without a way out. Screenshots are left in build/web-test*.png.
#
# Usage: scripts/web-test.sh BASE_PATH
set -euo pipefail
[ "$#" -eq 1 ] || { echo "usage: scripts/web-test.sh BASE_PATH" >&2; exit 2; }
ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
. "$ROOT/scripts/engine.sh"
node=$("$ROOT/scripts/pull-image.sh" "$(cat "$ROOT/node.ref")")
image=$("$ROOT/scripts/pull-image.sh" "$(cat "$ROOT/docker/headless-shell.ref")")

browser=$(engine run --detach --init --network none --memory 2g --cpus 2 --shm-size 512m "$image")
trap 'engine rm --force "$browser" >/dev/null' EXIT
if ! engine run --rm --init --network "container:$browser" --user "$(id -u):$(id -g)" ${ENGINE_RUN[@]+"${ENGINE_RUN[@]}"} \
    -v "$(volume "$ROOT" "$ROOT")" -w "$ROOT" -e HOME="$ROOT/build/home" \
    "$node" timeout 180 node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
    apps/mobile/web-test/page.ts build/web "$1" </dev/null; then
    engine logs "$browser" 2>&1 | tail -n 30 >&2
    exit 1
fi
