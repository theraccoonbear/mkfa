#!/usr/bin/env bash
# Give Expo's scan for module classes 120 s instead of 5 s. A busy Mac takes
# longer than 5 s to start the scanner, which fails the build, and Expo has no
# setting for the limit (ADR-1006). Fails when an update of Expo has changed the
# line, so that this step is looked at again.
#
# Usage: scripts/ios-scan-limit.sh NODE_MODULES
set -euo pipefail
[ "$#" -eq 1 ] || { echo "usage: scripts/ios-scan-limit.sh NODE_MODULES" >&2; exit 2; }
file=$1/expo-modules-autolinking/build/platforms/apple/moduleScanner.js
perl -0pi -e 's/(\.scanModules\(roots, \{\s*timeout: )5000\b/${1}120000/' "$file"
grep -q 'timeout: 120000$' "$file" ||
    { echo "ios-scan-limit: no limit of 5000 ms in $file" >&2; exit 1; }
