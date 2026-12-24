#!/usr/bin/env bash
# Run a command on a Mac with the pinned iOS toolchain (tools/ios/versions.env):
# Xcode must be installed, Node and CocoaPods are fetched into build/ios-tools.
# The counterpart of scripts/android.sh without a container (ADR-1006).
#
# Usage: scripts/ios.sh CMD...
#   MKFA_XCODE_DIR=DIR  where Xcode_VERSION.app is (default /Applications)
set -euo pipefail
[ "$#" -gt 0 ] || { echo "usage: scripts/ios.sh CMD..." >&2; exit 2; }
ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
set -a
. "$ROOT/tools/ios/versions.env"
set +a

xcode=${MKFA_XCODE_DIR:-/Applications}/Xcode_$XCODE.app
if [ ! -d "$xcode" ]; then
    echo "ios: no $xcode; choose an installed version in tools/ios/versions.env:" >&2
    ls -d "${xcode%/*}"/Xcode* >&2 || true
    exit 1
fi
export DEVELOPER_DIR=$xcode/Contents/Developer

tools=$ROOT/build/ios-tools
mkdir -p "$tools"
node=node-v$NODE-darwin-arm64
if [ ! -x "$tools/$node/bin/node" ]; then
    curl -fsSL --retry 5 --retry-all-errors --retry-delay 5 \
        -o "$tools/$node.tar.gz" "https://nodejs.org/dist/v$NODE/$node.tar.gz"
    echo "$NODE_SHA256  $tools/$node.tar.gz" | shasum -a 256 -c - >&2
    tar -xzf "$tools/$node.tar.gz" -C "$tools"
fi
export PATH="$tools/$node/bin:$PATH"

# CocoaPods fails under a locale that is not UTF-8
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
if [ "$(pod --version 2>/dev/null)" != "$COCOAPODS" ]; then
    gems=$tools/cocoapods-$COCOAPODS
    [ -x "$gems/bin/pod" ] ||
        "$ROOT/scripts/ios-retry.sh" gem install cocoapods -v "$COCOAPODS" --no-document -i "$gems" >&2
    GEM_PATH=$gems:$(gem environment gempath)
    export GEM_PATH PATH="$gems/bin:$PATH"
fi
exec "$@"
