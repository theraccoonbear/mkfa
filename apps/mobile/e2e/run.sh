#!/usr/bin/env bash
# Boot an emulator without a window and run the tests of this directory against it.
# Runs in the emulator container, after the APKs of "build-apk.sh test" are built:
# make recorder-test.
#
# Usage: run.sh [recorder|others]   (default: both, one after the other)
# CI runs each part in a job of its own (#203).
set -euo pipefail
root=$(cd "$(dirname "$0")/../../.." && pwd -P)
e2e=$root/apps/mobile/e2e
# In this order: gpx adds to the recordings of history, and uninstall looks for them at the end.
others=(history gpx land follow facing ground kept places share uninstall)
listed=$(printf '%s.e2e.mts\n' recorder "${others[@]}" | sort)
found=$(cd "$e2e" && printf '%s\n' *.e2e.mts | sort)
[ "$listed" = "$found" ] || { echo "run.sh: not every test file is in one part:" $found >&2; exit 1; }
case ${1-} in
    recorder) parts=(recorder.e2e.mts) ;;
    others) parts=(prepare.mts "${others[@]/%/.e2e.mts}") ;;
    # recorder.e2e.mts itself leaves the device ready for the others.
    '') parts=(recorder.e2e.mts "${others[@]/%/.e2e.mts}") ;;
    *) echo "usage: run.sh [recorder|others]" >&2; exit 2 ;;
esac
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
for part in "${parts[@]}"; do
    node "$e2e/$part"
done
