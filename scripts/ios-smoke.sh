#!/usr/bin/env bash
# Start the app in a new simulator. It must show the distance label and still
# run some time later. Writes build/ios/screenshot.png, also when the check
# fails; crash reports go to build/ios-logs.
#
# Usage: scripts/ios.sh scripts/ios-smoke.sh APP.zip
#   MKFA_SMOKE_LIMIT=N  seconds until the label must show (default 120)
#   MKFA_SMOKE_STAY=N   seconds the app must keep running (default 30)
set -euo pipefail
[ "$#" -eq 1 ] || { echo "usage: scripts/ios-smoke.sh APP.zip" >&2; exit 2; }
ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
ID=io.github.theraccoonbear.mkfa
LIMIT=${MKFA_SMOKE_LIMIT:-120}
STAY=${MKFA_SMOKE_STAY:-30}
# The form of the label; its value is checked against GeographicLib in apps/mobile/test.
LABEL='^[[:space:]]*[0-9]+\.[0-9]{2} km[[:space:]]*$'
shot=${MKFA_SMOKE_OUT:-$ROOT/build/ios}/screenshot.png
logs=${MKFA_SMOKE_LOGS:-$ROOT/build/ios-logs}
reports=$HOME/Library/Logs/DiagnosticReports
mkdir -p "${shot%/*}" "$logs"
rm -f "$shot"

T=$(mktemp -d)
udid=
cleanup() {
    if [ -n "$udid" ]; then xcrun simctl delete "$udid" || true; fi
    rm -rf "$T"
}
trap cleanup EXIT
say() { echo "ios-smoke: $SECONDS s: $*"; }
running() { kill -0 "$pid" 2>/dev/null; }
shoot() { xcrun simctl io "$udid" screenshot "$shot" >/dev/null 2>&1; }
label() { "$T/ocr" "$shot" >"$T/text" && grep -E "$LABEL" "$T/text"; }
die() {
    say "FAIL: $*" >&2
    shoot || true
    xcrun simctl spawn "$udid" log show --last 5m --style compact \
        --predicate 'process == "mkfa"' >"$logs/app.log" 2>&1 || true
    grep -iE 'fatal|exception|error' "$logs/app.log" | head -n 20 >&2 || true
    # the report is written a moment after the crash
    sleep 5
    cp "$reports"/mkfa-*.ips "$logs/" 2>/dev/null || true
    exit 1
}

mkdir "$T/app"
unzip -q "$1" -d "$T/app"
xcrun --sdk macosx swiftc -o "$T/ocr" "$ROOT/scripts/ios-ocr.swift"
udid=$(xcrun simctl create mkfa-smoke "$SIM_DEVICE" "$SIM_RUNTIME")
xcrun simctl bootstatus "$udid" -b >/dev/null
say "simulator ready"
xcrun simctl install "$udid" "$T/app/mkfa.app"
say "app installed"
launched=$(xcrun simctl launch "$udid" "$ID") || die "the app does not start"
# "BUNDLE-ID: PID"; the processes of a simulator are processes of the Mac
pid=${launched##*: }
start=$SECONDS
say "app started, process $pid"

until shoot && label; do
    running || die "the app stopped before it showed the distance"
    [ $((SECONDS - start)) -lt "$LIMIT" ] || die "no distance label after $LIMIT s; text on screen: $(cat "$T/text" 2>/dev/null)"
    sleep 2
done
say "the distance label shows"
while [ $((SECONDS - start)) -lt "$STAY" ]; do
    running || die "the app stopped after it showed the distance"
    sleep 1
done
{ shoot && label; } || die "the distance label is gone"
running || die "the app stopped after it showed the distance"
say "ok: still running after $((SECONDS - start)) s"
