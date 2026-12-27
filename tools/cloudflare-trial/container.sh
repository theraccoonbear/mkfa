#!/usr/bin/env bash
# Run a command in the pinned container with network and with the login of
# Cloudflare. The login is kept outside the checkout, readable by this user
# only, and is not the one of any other project. Under SELinux it gets a label
# private to the container that runs (Z), so that no other container can read it.
#
# Usage: tools/cloudflare-trial/container.sh CMD...
#   MKFA_LOGIN_PORT=N  publish port N of the container on 127.0.0.1 only, for the
#                      callback of the login (login.sh --callback)
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd -P)
. "$ROOT/scripts/engine.sh"
LOGIN=${XDG_CONFIG_HOME:-$HOME/.config}/mkfa-cloudflare
mkdir -p "$LOGIN"
chmod 700 "$LOGIN"
IMAGE=$("$ROOT/scripts/pull-image.sh" "$(cat "$ROOT/node.ref")")
publish=()
[ -z "${MKFA_LOGIN_PORT:-}" ] || publish=(-p "127.0.0.1:$MKFA_LOGIN_PORT:$MKFA_LOGIN_PORT")
exec "$ENGINE" run --rm --init --user "$(id -u):$(id -g)" ${ENGINE_RUN[@]+"${ENGINE_RUN[@]}"} ${publish[@]+"${publish[@]}"} \
    -v "$(volume "$ROOT" "$ROOT")" -w "$ROOT/tools/cloudflare-trial" \
    -v "$LOGIN:/login${ENGINE_RELABEL:+:Z}" -e HOME=/login \
    -e WRANGLER_SEND_METRICS=false -e WRANGLER_SEND_ERROR_REPORTS=false \
    -e WRANGLER_NO_SKILLS_UPDATE_PROMPTS=true -e CI="${CI:-}" \
    -e CLOUDFLARE_ACCOUNT_ID -e ROUNDS -e IDLE_SECONDS -e WARM_UP -e SERIES \
    -e SPACING_MS -e COOL_DOWN_SECONDS \
    "$IMAGE" ./token.sh "$@" </dev/null
