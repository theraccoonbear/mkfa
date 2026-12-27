#!/usr/bin/env bash
# Run wrangler in the pinned container with the login (container.sh). To log
# in, use login.sh.
#
# Usage: tools/cloudflare-trial/wrangler.sh ARG...
set -euo pipefail
exec "$(dirname "$0")/container.sh" node_modules/.bin/wrangler "$@"
