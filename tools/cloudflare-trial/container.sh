#!/usr/bin/env bash
# Run a command in the pinned container with network and with the login of
# Cloudflare. The login is kept outside the checkout, readable by this user
# only, and is not the one of any other project.
#
# Usage: tools/cloudflare-trial/container.sh CMD...
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd -P)
LOGIN=${XDG_CONFIG_HOME:-$HOME/.config}/mkfa-cloudflare
mkdir -p "$LOGIN"
chmod 700 "$LOGIN"
IMAGE=$("$ROOT/scripts/pull-image.sh" "$(cat "$ROOT/node.ref")")
exec docker run --rm --init --user "$(id -u):$(id -g)" \
    -v "$ROOT:$ROOT" -w "$ROOT/tools/cloudflare-trial" -v "$LOGIN:/login" -e HOME=/login \
    -e WRANGLER_SEND_METRICS=false -e WRANGLER_SEND_ERROR_REPORTS=false -e CI="${CI:-}" \
    -e CLOUDFLARE_ACCOUNT_ID -e ROUNDS -e IDLE_SECONDS -e WARM_UP -e SERIES \
    "$IMAGE" "$@" </dev/null
