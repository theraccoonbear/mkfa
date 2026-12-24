#!/usr/bin/env bash
# Install one archive of Google's Android repository into the SDK.
#
# Usage: fetch-sdk ARCHIVE SHA256 DIRECTORY
#   DIRECTORY  where it goes under $ANDROID_HOME
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl -fsSL --retry 5 --retry-all-errors --retry-delay 5 \
    -o "$tmp/archive.zip" "https://dl.google.com/android/repository/$1"
echo "$2  $tmp/archive.zip" | sha256sum --check --quiet
unzip -q "$tmp/archive.zip" -d "$tmp/content"
# most archives hold a single directory, CMake's holds the files themselves
set -- "$ANDROID_HOME/$3" "$tmp/content"/*
if [ "$#" -gt 2 ]; then set -- "$1" "$tmp/content"; fi
mkdir -p "$(dirname "$1")"
mv "$2" "$1"
chmod -R a+rX "$1"
