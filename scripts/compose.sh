#!/usr/bin/env bash
# docker compose on compose.yaml, from a pinned container, so that the host
# needs no compose plugin. Reads .env and the variables passed on below.
#
# Usage: scripts/compose.sh ARGS...    e.g. scripts/compose.sh up --build
set -eu
# docker:29-cli
IMAGE=public.ecr.aws/docker/library/docker@sha256:cc8dfc3346c62e18fef4a763004e6a4a09edbe23c2796b5a531bc416fea27439
SOCKET=/var/run/docker.sock
ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
. "$ROOT/scripts/engine.sh"
if [ "$ENGINE" != docker ]; then
    # The compose container talks to the engine through its socket. Under SELinux a
    # confined container may not use podman's socket, so this needs more than a mount.
    echo "compose.sh: needs docker; with $ENGINE it is not supported yet (#129)" >&2
    exit 1
fi
pull() { "$ROOT/scripts/pull-image.sh" "$1"; }
IMAGE=$(pull "$IMAGE")
for arg in "$@"; do
    case $arg in up | build | create | run | pull) # the commands that need the images of compose.yaml
        MKFA_NODE_IMAGE=$(pull "$(cat "$ROOT/node.ref")")
        MKFA_POSTGIS_IMAGE=$(pull "$(sed -n 's/.*{MKFA_POSTGIS_IMAGE:-\(.*\)}$/\1/p' "$ROOT/compose.yaml")")
        export MKFA_NODE_IMAGE MKFA_POSTGIS_IMAGE
        break
        ;;
    esac
done
tty=()
if [ -t 0 ] && [ -t 1 ]; then tty=(--interactive --tty); fi
mkdir -p "$ROOT/build/home"
exec "$ENGINE" run --rm --init "${tty[@]}" ${ENGINE_RUN[@]+"${ENGINE_RUN[@]}"} \
    --user "$(id -u):$(id -g)" --group-add "$(stat -c %g "$SOCKET")" -v "$SOCKET:$SOCKET" \
    -v "$(volume "$ROOT" "$ROOT")" -w "$ROOT" -e HOME="$ROOT/build/home" \
    -e COMPOSE_PROJECT_NAME -e POSTGRES_PASSWORD -e SERVE_PASSWORD -e MKFA_IMAGE -e MKFA_PORT -e LOG_LEVEL \
    -e MKFA_NODE_IMAGE -e MKFA_POSTGIS_IMAGE \
    -e LAND_SOURCES -e TRUSTED_PROXIES -e AUTH_BASE_URL -e AUTH_REDIRECTS \
    -e GOOGLE_CLIENT_ID -e GOOGLE_CLIENT_SECRET -e FACEBOOK_CLIENT_ID -e FACEBOOK_CLIENT_SECRET \
    -e GITHUB_CLIENT_ID -e GITHUB_CLIENT_SECRET \
    "$IMAGE" docker compose "$@"
