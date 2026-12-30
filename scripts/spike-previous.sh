#!/usr/bin/env bash
# Spike for #155, never to be merged: build the app of the first spike build for the emulator, so
# that the test can install the present one over it. For a CI checkout: it rewrites apps/mobile.
set -euo pipefail
previous=1a2997d8f4797caecd150e9577df7fe56bd3d4e4
cd "$(dirname "$0")/.."
git fetch -q --depth 1 origin "$previous"
git checkout -q "$previous" -- apps/mobile
git diff --name-only --diff-filter=A "$previous" HEAD -- apps/mobile | xargs -r rm -f
scripts/android.sh env apps/mobile/build-apk.sh test
mkdir -p build/previous
cp build/apk-test/app.apk build/previous/app.apk
git checkout -q HEAD -- apps/mobile
git status --short
