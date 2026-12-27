#!/usr/bin/env bash
# Boot an emulator without a window and run recorder.e2e.mts, history.e2e.mts,
# gpx.e2e.mts, land.e2e.mts, follow.e2e.mts, ground.e2e.mts, kept.e2e.mts and
# uninstall.e2e.mts against it.
# Runs in the emulator container, after the APKs of "build-apk.sh test" are built:
# make recorder-test.
set -euo pipefail
root=$(cd "$(dirname "$0")/../../.." && pwd -P)
work=$root/build/emulator
avd=$work/avd/test.avd
rm -rf "$work"
mkdir -p "$avd"
export ANDROID_AVD_HOME=$work/avd ANDROID_EMULATOR_HOME=$work
cat >"$work/avd/test.ini" <<EOF
path=$avd
target=android-36
EOF
cat >"$avd/config.ini" <<EOF
abi.type=x86_64
disk.dataPartition.size=4G
hw.cpu.arch=x86_64
hw.gps=yes
hw.keyboard=yes
hw.lcd.density=320
hw.lcd.height=1280
hw.lcd.width=720
image.sysdir.1=system-images/android-36/default/x86_64/
tag.id=default
EOF
# SwiftShader behind ANGLE: with the emulator's own GL, MapLibre's dashes are missing, and icons
# unless their paint depends on the feature (ADR-1139).
"$ANDROID_HOME/emulator/emulator" -avd test -no-window -no-audio -no-boot-anim -no-snapshot \
    -no-metrics -gpu swangle -cores 2 -memory 2560 >"$work/emulator.log" 2>&1 &
emulator=$!
export PATH=$ANDROID_HOME/platform-tools:$PATH
# Not killed at once: the emulator would leave its processes behind.
trap 'timeout 60 adb logcat -d -b main,system,crash,events >"$work/device.log" 2>&1 || true
    adb emu kill >/dev/null 2>&1 || kill "$emulator" 2>/dev/null; wait "$emulator" || true' EXIT
until timeout 5 adb wait-for-device; do
    kill -0 "$emulator" 2>/dev/null || { tail -n 40 "$work/emulator.log" >&2; exit 1; }
done
node "$root/apps/mobile/e2e/recorder.e2e.mts"
# Not for merging: shows that these tests fail without icons and without letters.
for missing in icons letters; do
    echo "PROOF: without $missing"
    PROOF=$missing node "$root/apps/mobile/e2e/kept.e2e.mts" || echo "PROOF: failed without $missing"
    mkdir -p "$work/$missing"
    for picture in "$work"/kept*.png; do mv "$picture" "$work/without-$missing-$(basename "$picture")"; done
done
echo "PROOF: with both"
node "$root/apps/mobile/e2e/kept.e2e.mts"
