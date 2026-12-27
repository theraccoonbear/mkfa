#!/usr/bin/env bash
# Log in to Cloudflare for the trial, in the pinned container. The login is kept
# in ~/.config/mkfa-cloudflare (container.sh). Wrangler prints an address and a
# code, or a link; open it in a browser on this machine and approve.
#
# Usage: tools/cloudflare-trial/login.sh [--callback]
#   (none)      device authorization (RFC 8628): no port is opened; the code is
#               valid for at most 5 minutes
#   --callback  the usual redirect to http://localhost:8976/oauth/callback, with
#               port 8976 published on 127.0.0.1 only for this run; the link is
#               valid for 2 minutes
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd -P)
ROOT=$(cd "$HERE/../.." && pwd -P)
PORT=8976 # the port of wrangler's fixed redirect address
WRANGLER=(timeout 600 node_modules/.bin/wrangler login --browser=false)

[ -d "$HERE/node_modules/wrangler" ] ||
    make -s -C "$ROOT" node_modules/.package-lock.json tools/cloudflare-trial/node_modules/.package-lock.json
case ${1:-} in
'') exec "$HERE/container.sh" "${WRANGLER[@]}" --device ;;
--callback)
    # In the container, localhost is the container's own; 0.0.0.0 there is
    # reachable only through the published port.
    MKFA_LOGIN_PORT=$PORT exec "$HERE/container.sh" "${WRANGLER[@]}" \
        --callback-host=0.0.0.0 --callback-port=$PORT
    ;;
*)
    sed -n '2,/^set/s/^# \{0,1\}//p' "$0" >&2
    exit 2
    ;;
esac
