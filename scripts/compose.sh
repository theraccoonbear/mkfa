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
if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
    for wait in 0 10 30 60; do
        sleep "$wait"
        if docker pull -q "$IMAGE" >&2; then break; fi
    done
fi
tty=()
if [ -t 0 ] && [ -t 1 ]; then tty=(--interactive --tty); fi
mkdir -p "$ROOT/build/home"
exec docker run --rm --init "${tty[@]}" \
    --user "$(id -u):$(id -g)" --group-add "$(stat -c %g "$SOCKET")" -v "$SOCKET:$SOCKET" \
    -v "$ROOT:$ROOT" -w "$ROOT" -e HOME="$ROOT/build/home" \
    -e COMPOSE_PROJECT_NAME -e POSTGRES_PASSWORD -e SERVE_PASSWORD -e MKFA_IMAGE -e MKFA_PORT -e LOG_LEVEL \
    -e LAND_SOURCES -e TRUSTED_PROXIES \
    "$IMAGE" docker compose "$@"
