#!/usr/bin/env bash
# Run a command in the Android toolchain container (docker/android) with this
# checkout at the same path, as the calling user. The image is built when its
# definition has changed. Gradle's cache is build/gradle.
#
# Usage: scripts/android.sh [--emulator] CMD...
#   --emulator              use the image with an emulator (docker/emulator); needs /dev/kvm;
#                           without a network, because tests do not call live services
#   MKFA_ANDROID_MEMORY=N   memory limit (default 6g, no swap)
#   MKFA_ANDROID_CPUS=N     CPU limit (default 2)
#   MKFA_ANDROID_TIMEOUT=N  seconds CMD may run (default 3600)
set -eu
emulator=0
if [ "${1:-}" = --emulator ]; then emulator=1; shift; fi
[ "$#" -gt 0 ] || { echo "usage: scripts/android.sh [--emulator] CMD..." >&2; exit 2; }
ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
. "$ROOT/scripts/engine.sh"
DEF=$ROOT/docker/android
MEMORY=${MKFA_ANDROID_MEMORY:-6g}
IMAGE=mkfa-android:$(cat "$ROOT/node.ref" "$DEF"/* | sha256sum | cut -c1-16)
build() { # IMAGE DIRECTORY ARG...: build an image, tried again when a download fails
    for wait in 0 10 30 60; do
        sleep "$wait"
        if engine build "${@:3}" -t "$1" "$2" >&2; then return; fi
    done
    echo "android: cannot build $1" >&2
    exit 1
}
if ! engine image inspect "$IMAGE" >/dev/null 2>&1; then
    node=$("$ROOT/scripts/pull-image.sh" "$(cat "$ROOT/node.ref")")
    gradle=$("$ROOT/scripts/pull-image.sh" "$(cat "$DEF/gradle.ref")")
    build "$IMAGE" "$DEF" --build-arg "NODE_IMAGE=$node" --build-arg "GRADLE_IMAGE=$gradle"
fi
options=()
if [ "$emulator" = 1 ]; then
    [ -e /dev/kvm ] || { echo "android: no /dev/kvm, so no emulator" >&2; exit 1; }
    base=$IMAGE
    IMAGE=mkfa-emulator:$(echo "$base" | cat - "$ROOT"/docker/emulator/* | sha256sum | cut -c1-16)
    engine image inspect "$IMAGE" >/dev/null 2>&1 ||
        build "$IMAGE" "$ROOT/docker/emulator" --build-arg "ANDROID_IMAGE=$base"
    options=(--network none --device /dev/kvm --group-add "$(stat -c %g /dev/kvm)")
fi
mkdir -p "$ROOT/build/home" "$ROOT/build/gradle"
# timeout runs inside the container: killing the client would leave it running
exec "$ENGINE" run --rm --init --user "$(id -u):$(id -g)" ${ENGINE_RUN[@]+"${ENGINE_RUN[@]}"} \
    --memory "$MEMORY" --memory-swap "$MEMORY" --cpus "${MKFA_ANDROID_CPUS:-2}" \
    -v "$(volume "$ROOT" "$ROOT")" -w "$ROOT" -e HOME="$ROOT/build/home" -e CI="${CI:-}" \
    ${options[@]+"${options[@]}"} \
    -e GRADLE_USER_HOME="$ROOT/build/gradle" -e MKFA_ABIS="${MKFA_ABIS:-}" \
    "$IMAGE" timeout "${MKFA_ANDROID_TIMEOUT:-3600}" "$@" </dev/null
