#!/usr/bin/env bash
# Run a command that only downloads (gem, pod install, Swift package
# resolution), and again when the network or a server failed it. Any other
# failure is final. A build never runs through this script.
#
# Usage: scripts/ios-retry.sh CMD...
set -uo pipefail
[ "$#" -gt 0 ] || { echo "usage: scripts/ios-retry.sh CMD..." >&2; exit 2; }
log=$(mktemp)
trap 'rm -f "$log"' EXIT
download='curl: \([0-9]+\)|Failed to download|failed downloading|Failed to clone|unable to access|Could not resolve host|requested URL returned error|CDN: trunk|Gem::RemoteFetcher|Net::(Open|Read)Timeout'
# A prebuilt React Native or Hermes that is not found, if only for a moment,
# makes pod install succeed and the build compile it from source. The versions
# in use have prebuilt files, so this is a failed download too.
source='reverting to building from source|\[Hermes\] Using the latest commit from'
for wait in 10 30 60 0; do
    "$@" 2>&1 | tee "$log"
    status=${PIPESTATUS[0]}
    if grep -qE "$source" "$log"; then
        [ "$status" -ne 0 ] || status=1
    elif [ "$status" -eq 0 ] || ! grep -qE "$download" "$log"; then
        exit "$status"
    fi
    [ "$wait" -ne 0 ] || exit "$status"
    echo "ios-retry: a download failed; again in $wait s" >&2
    sleep "$wait"
done
