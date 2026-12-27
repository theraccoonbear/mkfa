#!/usr/bin/env bash
# Make Expo's fetch on Android mark a response as started before OkHttp gets the
# request. The other way round, a request that fails at once, as without a
# network, is never reported and fetch waits until it is aborted (#161).
# Fails when an update of Expo has changed the lines. Expo has the same change
# on its main branch (expo/expo#56040): remove this once the installed version
# has it. ImmediateFailureTest.kt tests the result.
#
# Usage: expo-fetch-order.sh NODE_MODULES
set -euo pipefail
[ "$#" -eq 1 ] || { echo "usage: expo-fetch-order.sh NODE_MODULES" >&2; exit 2; }
file=$1/expo/android/src/main/java/expo/modules/fetch/NativeRequest.kt
perl -0pi -e 's/( *this\.task\?\.enqueue\(this\.response\)\n)( *response\.onStarted\(\)\n)/$2$1/' "$file"
perl -0ne 'exit !/^ *response\.onStarted\(\)\n *this\.task\?\.enqueue\(this\.response\)$/m' "$file" ||
    { echo "expo-fetch-order: not the expected lines in $file" >&2; exit 1; }
