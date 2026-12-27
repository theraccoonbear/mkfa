#!/usr/bin/env bash
# Tests of apps/mobile/expo-fetch-order.sh, on a copy of the installed Expo.
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
fail=0
expect() { # STATUS NAME
    "$ROOT/apps/mobile/expo-fetch-order.sh" "$T" >/dev/null 2>&1
    if [ "$?" -eq "$1" ]; then echo "ok   $2"; else echo "FAIL $2"; fail=1; fi
}
request=expo/android/src/main/java/expo/modules/fetch/NativeRequest.kt
mkdir -p "$T/${request%/*}"
cp "$ROOT/node_modules/$request" "$T/$request"
expect 0 "the order in the installed Expo is corrected"
cp "$T/$request" "$T/corrected"
expect 0 "an order that is already correct is accepted"
if cmp -s "$T/$request" "$T/corrected"; then echo "ok   and stays"; else echo "FAIL and stays"; fail=1; fi
sed -i 's/response.onStarted()/response.started()/' "$T/$request"
expect 1 "lines that Expo has changed are reported"
exit "$fail"
