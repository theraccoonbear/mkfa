#!/usr/bin/env bash
# Build build/apk/mkfa-VARIANT.apk. Runs in the Android container: make apk.
#
# Usage: build-apk.sh [release|debug]
#   release  runs on its own, JavaScript included
#   debug    development build: loads JavaScript from a running Metro server
#   MKFA_ABIS=LIST  comma-separated ABIs (default arm64-v8a)
#
# Both are signed with the public debug key of Expo's template; there is no
# release key.
set -euo pipefail
variant=${1:-release}
case $variant in release | debug) ;; *) echo "usage: build-apk.sh [release|debug]" >&2; exit 2 ;; esac
cd "$(dirname "$0")"
export EXPO_NO_TELEMETRY=1
npx --no-install expo prebuild --platform android --no-install --clean
cd android
# sdkDownload=false: a component missing from the image fails the build instead
# of being fetched unpinned.
../../../scripts/gradle-retry.sh --no-daemon --build-cache --max-workers=2 \
    -Dorg.gradle.jvmargs="-Xmx2560m -XX:MaxMetaspaceSize=1g" \
    -Pkotlin.compiler.execution.strategy=in-process \
    -Pandroid.builder.sdkDownload=false \
    -Pandroid.cmakeVersion=3.30.5 \
    -PreactNativeArchitectures="${MKFA_ABIS:-arm64-v8a}" \
    ":app:assemble${variant^}"
out=../../../build/apk
mkdir -p "$out"
cp "app/build/outputs/apk/$variant/app-$variant.apk" "$out/mkfa-$variant.apk"
"$ANDROID_HOME/build-tools/37.0.0/apksigner" verify --print-certs "$out/mkfa-$variant.apk"
ls -l "$out/mkfa-$variant.apk"
