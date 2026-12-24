#!/usr/bin/env bash
# Run a command in the Android toolchain container (docker/android) with this
# checkout at the same path, as the calling user. The image is built when its
# definition has changed. Gradle's cache is build/gradle.
#
# Usage: scripts/android.sh CMD...
#   MKFA_ANDROID_MEMORY=N   memory limit (default 6g, no swap)
#   MKFA_ANDROID_CPUS=N     CPU limit (default 2)
#   MKFA_ANDROID_TIMEOUT=N  seconds CMD may run (default 3600)
set -eu
[ "$#" -gt 0 ] || { echo "usage: scripts/android.sh CMD..." >&2; exit 2; }
ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
DEF=$ROOT/docker/android
MEMORY=${MKFA_ANDROID_MEMORY:-6g}
IMAGE=mkfa-android:$(cat "$ROOT/node.ref" "$DEF"/* | sha256sum | cut -c1-16)
if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
    node=$("$ROOT/scripts/pull-image.sh" "$(cat "$ROOT/node.ref")")
    gradle=$("$ROOT/scripts/pull-image.sh" "$(cat "$DEF/gradle.ref")")
    built=0
    for wait in 0 10 30 60; do
        sleep "$wait"
        if docker build --build-arg "NODE_IMAGE=$node" --build-arg "GRADLE_IMAGE=$gradle" \
            -t "$IMAGE" "$DEF" >&2; then
            built=1
            break
        fi
    done
    [ "$built" = 1 ] || { echo "android: cannot build $IMAGE" >&2; exit 1; }
fi
mkdir -p "$ROOT/build/home" "$ROOT/build/gradle"
# timeout runs inside the container: killing the client would leave it running
exec docker run --rm --init --user "$(id -u):$(id -g)" \
    --memory "$MEMORY" --memory-swap "$MEMORY" --cpus "${MKFA_ANDROID_CPUS:-2}" \
    -v "$ROOT:$ROOT" -w "$ROOT" -e HOME="$ROOT/build/home" -e CI="${CI:-}" \
    -e GRADLE_USER_HOME="$ROOT/build/gradle" -e MKFA_ABIS="${MKFA_ABIS:-}" \
    "$IMAGE" timeout "${MKFA_ANDROID_TIMEOUT:-3600}" "$@" </dev/null
