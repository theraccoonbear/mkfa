#!/usr/bin/env bash
# Build build/apk/mkfa-VARIANT.apk. Runs in the Android container: make apk.
#
# Usage: build-apk.sh [release|debug|test]
#   release  runs on its own, JavaScript included
#   debug    development build: loads JavaScript from a running Metro server
#   test     runs the recorder's unit tests and one of Expo's fetch, and builds
#            what e2e/run.sh needs in build/apk-test: the release app for the
#            emulator, and the recorder's instrumented tests
#   MKFA_ABIS=LIST  comma-separated ABIs (default arm64-v8a, for test x86_64)
#
# All are signed with the public debug key of Expo's template; there is no
# release key.
set -euo pipefail
variant=${1:-release}
abis=arm64-v8a
case $variant in
    release | debug) tasks=(":app:assemble${variant^}") ;;
    test)
        tasks=(--init-script ../expo-test/release.gradle
            :expo:testReleaseUnitTest --tests expo.modules.fetch.ImmediateFailureTest
            :app:assembleRelease :recorder:testReleaseUnitTest :recorder:assembleReleaseAndroidTest)
        abis=x86_64
        ;;
    *) echo "usage: build-apk.sh [release|debug|test]" >&2; exit 2 ;;
esac
cd "$(dirname "$0")"
export EXPO_NO_TELEMETRY=1
./expo-fetch-order.sh ../../node_modules
if [ "$variant" = test ]; then
    cp expo-test/ImmediateFailureTest.kt ../../node_modules/expo/android/src/test/java/expo/modules/fetch/
fi
# Temporary, for #182: the symbols of the map take 4 s to load.
sed -i 's/^        List<Map.Entry<String, DownloadedImage>> images = new ArrayList<>();$/&\n        android.os.SystemClock.sleep(4000);/' \
    ../../node_modules/@maplibre/maplibre-react-native/android/src/main/java/org/maplibre/reactnative/utils/DownloadMapImageTask.java
grep -q 'sleep(4000)' ../../node_modules/@maplibre/maplibre-react-native/android/src/main/java/org/maplibre/reactnative/utils/DownloadMapImageTask.java
npx --no-install expo prebuild --platform android --no-install --clean
cd android
# sdkDownload=false: a component missing from the image fails the build instead
# of being fetched unpinned.
../../../scripts/gradle-retry.sh --no-daemon --build-cache --max-workers=2 \
    -Dorg.gradle.jvmargs="-Xmx2560m -XX:MaxMetaspaceSize=1g" \
    -Pkotlin.compiler.execution.strategy=in-process \
    -Pandroid.builder.sdkDownload=false \
    -Pandroid.cmakeVersion=3.30.5 \
    -PreactNativeArchitectures="${MKFA_ABIS:-$abis}" \
    "${tasks[@]}"
apks=app/build/outputs/apk
if [ "$variant" = test ]; then
    out=../../../build/apk-test
    mkdir -p "$out"
    cp "$apks/release/app-release.apk" "$out/app.apk"
    cp ../modules/recorder/android/build/outputs/apk/androidTest/release/*.apk "$out/recorder-test.apk"
    ls -l "$out"
    exit
fi
out=../../../build/apk
mkdir -p "$out"
cp "$apks/$variant/app-$variant.apk" "$out/mkfa-$variant.apk"
"$ANDROID_HOME/build-tools/37.0.0/apksigner" verify --print-certs "$out/mkfa-$variant.apk"
ls -l "$out/mkfa-$variant.apk"
