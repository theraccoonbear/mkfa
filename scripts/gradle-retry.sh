#!/usr/bin/env bash
# Run gradle, and again when it could not get a dependency. Gradle repeats a
# request that times out, but takes a wrong "not found" from a repository as
# final. Any other failure is final here too: a broken build is not retried.
#
# Usage: scripts/gradle-retry.sh ARG...
set -uo pipefail
log=$(mktemp)
trap 'rm -f "$log"' EXIT
missing='was not found in any of the following sources|Could not (resolve|find|download|GET|HEAD) '
for wait in 10 30 60 0; do
    gradle "$@" 2>&1 | tee "$log"
    status=${PIPESTATUS[0]}
    if [ "$status" -eq 0 ] || [ "$wait" -eq 0 ] || ! grep -qE "$missing" "$log"; then exit "$status"; fi
    echo "gradle-retry: a dependency was not available; again in $wait s" >&2
    sleep "$wait"
done
