#!/usr/bin/env bash
# Start the app in a new simulator, on a machine that takes itself for the tile
# server. Without that server the app must show the distance and the route, and
# still run some time later. Then a stand-in for the server starts, and the map
# must appear under the same route. Writes build/ios/screenshot-offline.png and
# build/ios/screenshot.png, the latter also when the check fails; the app's log
# then goes to build/ios-logs/app.log. A picture in which the label could not be
# read, although it was there before, is kept as build/ios/screenshot-unread-N.png.
#
# Usage: scripts/ios.sh scripts/ios-smoke.sh APP.zip
#   MKFA_SMOKE_LIMIT=N  seconds until the label and the route, and later the map, must show (default 120)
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
mkdir -p "${shot%/*}" "$logs"
offline=${shot%.png}-offline.png
rm -f "$shot" "$offline" "${shot%.png}"-unread-*.png

T=$(mktemp -d)
udid=
server=
cleanup() {
    if [ -n "$server" ]; then kill "$server" || true; fi
    if [ -n "$udid" ]; then xcrun simctl delete "$udid" || true; fi
    rm -rf "$T"
}
trap cleanup EXIT
say() { echo "ios-smoke: $SECONDS s: $*"; }
running() { kill -0 "$pid" 2>/dev/null; }
shoot() { xcrun simctl io "$udid" screenshot "$shot" >/dev/null 2>&1; }
label() { "$T/ocr" "$shot" >"$T/text" && grep -E "$LABEL" "$T/text"; }
# Text recognition can miss the label in one picture: only three in a row count.
still_labelled() {
    local try
    for try in 1 2 3; do
        if shoot && label; then return 0; fi
        cp "$shot" "${shot%.png}-unread-$try.png" || true
        say "the distance label is not read, picture $try: $(cat "$T/text" 2>/dev/null)" >&2
        sleep 2
    done
    return 1
}
says() { grep -q "$1" "$T/text"; }
# The box around the route in the last screenshot, if there is a line of some length
route() { awk '$1 == "route" && $2 > 2000 && $6 - $4 > 300 { print $3, $4, $5, $6; ok = 1 } END { exit !ok }' "$T/text"; }
same() { # BOX BOX: equal but for the smoothed edge of the line
    echo "$1 $2" | awk '{ for (i = 1; i <= 4; i++) { d = $i - $(i + 4); if (d < -3 || d > 3) exit 1 } }'
}
mapped() { awk '$1 == "land" && $2 > 50 { ok = 1 } END { exit !ok }' "$T/text"; }
die() {
    say "FAIL: $*" >&2
    shoot || true
    xcrun simctl spawn "$udid" log show --last 5m --style compact \
        --predicate 'process == "mkfa"' >"$logs/app.log" 2>&1 || true
    grep -iE 'fatal|exception|error' "$logs/app.log" | head -n 20 >&2 || true
    exit 1
}

mkdir "$T/app"
unzip -q "$1" -d "$T/app"
xcrun --sdk macosx swiftc -o "$T/ocr" -O "$ROOT/scripts/ios-ocr.swift"
udid=$(xcrun simctl create mkfa-smoke "$SIM_DEVICE" "$SIM_RUNTIME")
xcrun simctl bootstatus "$udid" -b >/dev/null
say "simulator ready"
"$ROOT/apps/mobile/e2e/tile-certificate.sh" "$T/tiles"
xcrun simctl keychain "$udid" add-root-cert "$T/tiles/ca.pem"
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
still_labelled || die "the distance label is gone"
running || die "the app stopped after it showed the distance"
say "still running after $((SECONDS - start)) s"
# A slow simulator draws it long after the label (#125).
until alone=$(route); do
    running || die "the app stopped before it showed the route"
    [ $((SECONDS - start)) -lt "$LIMIT" ] || die "no route without the tile server: $(grep '^route' "$T/text")"
    sleep 2
    still_labelled || die "the distance label is gone"
done
cp "$shot" "$offline"
says 'map is not available' || die "nothing says that the map is not available: $(cat "$T/text")"
! says OpenStreetMap || die "a credit without a map"
say "the route shows without the tile server, at $alone"

node "$ROOT/apps/mobile/e2e/tile-server.mts" "$T/tiles" >"$logs/tile-server.log" 2>&1 &
server=$!
start=$SECONDS
until shoot && label && mapped && says OpenStreetMap && ! says 'map .* not available'; do
    running || die "the app stopped before it showed the map"
    [ $((SECONDS - start)) -lt "$LIMIT" ] || die "no map after $LIMIT s; on screen: $(cat "$T/text"); the server: $(cat "$logs/tile-server.log")"
    sleep 2
done
online=$(route) || die "the route is gone when the map shows"
same "$alone" "$online" || die "the route moved from $alone to $online"
say "ok: the map appeared under the route after $((SECONDS - start)) s"
