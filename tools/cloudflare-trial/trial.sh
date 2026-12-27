#!/usr/bin/env bash
# The trial of the backend's costliest work on Cloudflare's free plan (#120,
# ADR-1055). It touches one Worker, mkfa-trial, and no other.
#
# Usage: tools/cloudflare-trial/trial.sh COMMAND
#   deploy    make the Worker, with a new secret kept in build/cloudflare-trial
#   measure   send made-up walks and print the tables, about two hours; the
#             length is printed first. ROUNDS, IDLE_SECONDS, WARM_UP, SERIES,
#             SPACING_MS and COOL_DOWN_SECONDS change it. What the live log says
#             besides the entries goes to build/cloudflare-trial/tail-errors.log
#   remove    delete the Worker with its objects, and check that they are gone
#   all       the three in turn; the Worker is removed whatever happens before
#   dry-run   all three against a stand-in for Cloudflare on this machine,
#             without network and without the login
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd -P)
ROOT=$(cd "$HERE/../.." && pwd -P)

run() { "$HERE/container.sh" node trial.ts "$1"; }
packages() { make -s -C "$ROOT" node_modules/.package-lock.json tools/cloudflare-trial/node_modules/.package-lock.json; }
finish() {
    status=$?
    trap - EXIT
    trap '' INT TERM
    if ! run remove; then
        echo "trial: NOT REMOVED: repeat tools/cloudflare-trial/trial.sh remove" >&2
        exit 1
    fi
    exit "$status"
}

case ${1:-} in
deploy | measure)
    packages
    run "$1"
    ;;
remove)
    [ -d "$HERE/node_modules/wrangler" ] || packages
    run remove
    ;;
all)
    packages
    trap finish EXIT
    trap 'exit 130' INT TERM
    run deploy
    run measure
    ;;
dry-run)
    packages
    "$ROOT/scripts/dev.sh" node tools/cloudflare-trial/dry-run.ts
    ;;
*)
    sed -n '2,/^set/s/^# \{0,1\}//p' "$0" >&2
    exit 2
    ;;
esac
