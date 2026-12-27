#!/usr/bin/env bash
# Tests of scripts/ios.sh, ios-retry.sh, ios-scan-limit.sh and ios-smoke.sh with
# stand-ins for the Mac's tools on PATH. The stand-in app is a process of this machine.
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
mkdir -p "$T/bin"
fail=0
result() { # NAME OK
    if [ "$2" = 1 ]; then echo "ok   $1"; else echo "FAIL $1"; fail=1; fi
}
stub() { # NAME: a script on PATH, from stdin
    cat >"$T/bin/$1"
    chmod +x "$T/bin/$1"
}
REAL_PATH=$PATH
export PATH="$T/bin:$PATH" STUB_LOG="$T/log"

# --- versions
. "$ROOT/tools/ios/versions.env"
[ "$(PATH=$REAL_PATH "$ROOT/scripts/dev.sh" node --version)" = "v$NODE" ] && ok=1 || ok=0
result "Node is the version in node.ref" "$ok"

# --- ios-retry.sh: a command that prints $STUB_TEXT and exits $STUB_STATUS the first $STUB_FAILS times
stub download <<'STUB'
#!/bin/sh
echo "download $*" >>"$STUB_LOG"
[ "$(grep -c '^download' "$STUB_LOG")" -gt "$STUB_FAILS" ] && exit 0
echo "$STUB_TEXT" >&2
exit "$STUB_STATUS"
STUB
printf '#!/bin/sh\necho "sleep $*" >>"$STUB_LOG"\n' | stub sleep
retry() { # NAME FAILS TEXT STATUS WANT RUNS
    : >"$STUB_LOG"
    STUB_FAILS=$2 STUB_TEXT=$3 STUB_STATUS=$4 "$ROOT/scripts/ios-retry.sh" download a "b c" >/dev/null 2>&1
    status=$?
    [ "$status" -eq "$5" ] && [ "$(grep -cx 'download a b c' "$STUB_LOG")" -eq "$6" ] && ok=1 || ok=0
    result "$1" "$ok"
}
prebuilt='[ReactNativeCore] No prebuilt artifacts found, reverting to building from source.'
retry "success runs once" 0 "" 0 0 1
retry "a failed download is tried again" 2 "curl: (56) Recv failure: Connection reset by peer" 3 0 3
retry "the last failure is reported" 9 "fatal: unable to access 'https://github.com/a/b/'" 3 3 4
retry "a wrong Podfile is not tried again" 1 "[!] Invalid Podfile file: syntax error" 3 3 1
retry "a missing prebuilt file is tried again" 1 "$prebuilt" 0 0 2
retry "a build from source is not accepted" 9 "$prebuilt" 0 1 4
rm "$T/bin/sleep"

# --- ios-scan-limit.sh, on a copy of the installed Expo
scan=expo-modules-autolinking/build/platforms/apple/moduleScanner.js
mkdir -p "$T/modules/${scan%/*}"
cp "$ROOT/node_modules/$scan" "$T/modules/$scan"
"$ROOT/scripts/ios-scan-limit.sh" "$T/modules" && ! grep -q 'timeout: 5000' "$T/modules/$scan" && ok=1 || ok=0
result "the limit of the installed Expo is raised" "$ok"
"$ROOT/scripts/ios-scan-limit.sh" "$T/modules" && ok=1 || ok=0
result "a limit that is already raised stays" "$ok"
echo 'scanner.scanModules(roots, { timeout: 7000 });' >"$T/modules/$scan"
"$ROOT/scripts/ios-scan-limit.sh" "$T/modules" 2>/dev/null && ok=0 || ok=1
result "a limit that Expo has changed is reported" "$ok"

# --- ios.sh: an Xcode directory, a Node archive with the wrong content
mkdir -p "$T/xcode"
MKFA_XCODE_DIR=$T/xcode "$ROOT/scripts/ios.sh" true >/dev/null 2>"$T/err"
[ "$?" -eq 1 ] && grep -q "no $T/xcode/Xcode_$XCODE.app" "$T/err" && ok=1 || ok=0
result "a missing Xcode is reported" "$ok"
# a copy, so that its build directory is not this checkout's
mkdir -p "$T/copy/scripts" "$T/copy/tools" "$T/xcode/Xcode_$XCODE.app"
cp "$ROOT/scripts/ios.sh" "$T/copy/scripts/"
cp -R "$ROOT/tools/ios" "$T/copy/tools/"
stub curl <<'STUB'
#!/bin/sh
while [ "$1" != -o ]; do shift; done
echo wrong >"$2"
STUB
MKFA_XCODE_DIR=$T/xcode "$T/copy/scripts/ios.sh" touch "$T/ran" >/dev/null 2>&1
[ "$?" -ne 0 ] && [ ! -e "$T/ran" ] && ok=1 || ok=0
result "a Node archive with another checksum is refused" "$ok"
tools=$T/copy/build/ios-tools
mkdir -p "$tools/node-v$NODE-darwin-arm64/bin"
printf '#!/bin/sh\n' >"$tools/node-v$NODE-darwin-arm64/bin/node"
chmod +x "$tools/node-v$NODE-darwin-arm64/bin/node"
printf '#!/bin/sh\necho %s\n' "$COCOAPODS" | stub pod
got=$(MKFA_XCODE_DIR=$T/xcode "$T/copy/scripts/ios.sh" sh -c 'echo "$DEVELOPER_DIR $(command -v node) $SIM_DEVICE"')
[ "$got" = "$T/xcode/Xcode_$XCODE.app/Contents/Developer $tools/node-v$NODE-darwin-arm64/bin/node $SIM_DEVICE" ] && ok=1 || ok=0
result "the command gets the pinned tools" "$ok"

# --- ios-smoke.sh: the app is a sleep of $STUB_LIVES seconds; the screen reads
# $STUB_SCREEN, and $STUB_LATER once the tile server runs; the readings whose
# numbers are in $STUB_MISREAD give something else, and those in $STUB_BARE have no route yet
printf '#!/bin/sh\n' | stub openssl
stub node <<'STUB'
#!/bin/sh
touch "$STUB_LOG.server"
exec sleep 20 >/dev/null 2>&1
STUB
printf '#!/bin/sh\nmkdir -p "$4/mkfa.app"\n' | stub unzip
stub xcrun <<'STUB'
#!/bin/bash
echo "xcrun $*" >>"$STUB_LOG"
case "$*" in
    *swiftc*)
        cat >"$5" <<'OCR'
#!/bin/sh
echo >>"$STUB_LOG.readings"
case " $STUB_MISREAD " in *" $(($(wc -l <"$STUB_LOG.readings"))) "*) echo misread; exit ;; esac
case " $STUB_BARE " in *" $(($(wc -l <"$STUB_LOG.readings"))) "*) echo "$STUB_SCREEN" | sed 's/^route .*/route 0 1200 2600 0 0/'; exit ;; esac
[ -e "$STUB_LOG.server" ] && echo "$STUB_LATER" || echo "$STUB_SCREEN"
OCR
        chmod +x "$5"
        ;;
    "simctl create"*) echo UDID ;;
    "simctl launch"*)
        [ "$STUB_LIVES" != none ] || exit 1
        sleep "$STUB_LIVES" >/dev/null 2>&1 &
        echo "$4: $!"
        ;;
    "simctl io"*) echo png >"$5" ;;
esac
STUB
smoke() { # NAME LIVES SCREEN WANT TEXT [LATER] [MISREAD] [BARE] [LIMIT]
    : >"$STUB_LOG"
    rm -f "$STUB_LOG.server" "$STUB_LOG.readings"
    SIM_DEVICE=d SIM_RUNTIME=r MKFA_SMOKE_LIMIT=${9:-4} MKFA_SMOKE_STAY=3 \
        MKFA_SMOKE_OUT=$T/out MKFA_SMOKE_LOGS=$T/logs STUB_LIVES=$2 STUB_SCREEN=$3 STUB_LATER=${6:-} STUB_MISREAD=${7:-} STUB_BARE=${8:-} \
        "$ROOT/scripts/ios-smoke.sh" app.zip >"$T/smoke" 2>&1
    status=$?
    [ "$status" -eq "$4" ] && grep -q "$5" "$T/smoke" && [ -s "$T/out/screenshot.png" ] &&
        grep -qx "xcrun simctl delete UDID" "$STUB_LOG" && ok=1 || ok=0
    result "$1" "$ok"
}
route=$'12.34 km\nRecording is not available here.\nroute 9000 100 300 900 1500'
offline=$route$'\nThe map is not available.\nland 0'
online=$route$'\nData from OpenStreetMap\nland 80'
smoke "an app that shows the route, and later the map, passes" 20 "$offline" 0 "ok: the map appeared" "$online"
smoke "a label that is misread once passes" 20 "$offline" 0 "picture 1: misread" "$online" "2"
[ -s "$T/out/screenshot-unread-1.png" ] && ok=1 || ok=0
result "the misread picture is kept" "$ok"
smoke "a label that goes away fails" 20 "$offline" 1 "the distance label is gone" "$online" "2 3 4"
smoke "an app without the route fails" 20 $'12.34 km\nThe map is not available.\nroute 0 1200 2600 0 0' 1 "no route without"
smoke "a route that is drawn long after the label passes" 20 "$offline" 0 "ok: the map appeared" "$online" "" "1 2 3" 15
smoke "an app that does not mention the missing map fails" 20 "$route" 1 "nothing says"
smoke "an app that never shows the map fails" 20 "$offline" 1 "no map after" "$offline"
smoke "an app that moves the route fails" 20 "$offline" 1 "the route moved" "${online/300/340}"
smoke "an app that does not start fails" none "" 1 "does not start"
smoke "an app that stops at start fails" 0 "9:41" 1 "stopped before"
smoke "an app that stops later fails" 1 "12.34 km" 1 "stopped after"
smoke "an app without the label fails" 20 "Data from OpenStreetMap" 1 "no distance label"
exit "$fail"
