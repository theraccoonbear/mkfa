#!/usr/bin/env bash
# Build build/ios/mkfa-simulator.zip: the release app for the simulator of an
# Apple silicon Mac, JavaScript included, not signed.
# Run it with the pinned tools: scripts/ios.sh scripts/ios-build.sh
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
cd "$ROOT"
export EXPO_NO_TELEMETRY=1 COCOAPODS_DISABLE_STATS=true
logs=$ROOT/build/ios-logs
derived=$ROOT/build/ios-derived
out=$ROOT/build/ios
mkdir -p "$logs" "$out"

step() { # NAME CMD...: run CMD and print how long it took
    local name=$1 start=$SECONDS
    shift
    echo "ios-build: $name"
    "$@"
    echo "ios-build: $name took $((SECONDS - start)) s"
}
xcode() {
    xcodebuild -workspace apps/mobile/ios/mkfa.xcworkspace -scheme mkfa \
        -configuration Release -sdk iphonesimulator \
        -destination 'generic/platform=iOS Simulator' \
        -derivedDataPath "$derived" "$@"
}
compile() {
    # what is not resolved by now fails the build instead of being fetched here
    if ! xcode -disableAutomaticPackageResolution ARCHS=arm64 CODE_SIGNING_ALLOWED=NO \
        COMPILER_INDEX_STORE_ENABLE=NO \
        COMPILATION_CACHE_ENABLE_CACHING=YES build >"$logs/xcodebuild.log" 2>&1; then
        grep -E '(error|fatal): |error:|\*\* BUILD' "$logs/xcodebuild.log" | head -n 40 >&2 || true
        tail -n 40 "$logs/xcodebuild.log" >&2
        return 1
    fi
}
prebuild() { (cd apps/mobile && npx --no-install expo prebuild --platform ios --no-install --clean); }
# from its own directory: autolinking looks for the app around the current one
pods() { (cd apps/mobile/ios && "$ROOT/scripts/ios-retry.sh" pod install); }

step "npm ci" npm ci --no-audit --no-fund
step "expo prebuild" prebuild
step "pod install" pods
step "Swift packages" scripts/ios-retry.sh xcodebuild -resolvePackageDependencies \
    -workspace apps/mobile/ios/mkfa.xcworkspace -scheme mkfa -derivedDataPath "$derived"
# what was resolved, for the ios-logs artifact
cp apps/mobile/ios/Podfile.lock "$logs/"
find apps/mobile/ios/mkfa.xcworkspace -name Package.resolved -exec cp {} "$logs/" \;
step "xcodebuild" compile

# temporary measurement: the same build with only the compilation cache left
du -sh "$derived"/*
rm -rf "$derived/Build" "$derived/ModuleCache.noindex"
step "xcodebuild with a warm cache" compile

app=$derived/Build/Products/Release-iphonesimulator/mkfa.app
[ -s "$app/main.jsbundle" ] || { echo "ios-build: $app has no JavaScript" >&2; exit 1; }
rm -f "$out/mkfa-simulator.zip"
ditto -c -k --keepParent "$app" "$out/mkfa-simulator.zip"
ls -l "$out/mkfa-simulator.zip"
