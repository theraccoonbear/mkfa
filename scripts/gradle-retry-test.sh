#!/usr/bin/env bash
# Tests of scripts/gradle-retry.sh with a stand-in gradle on PATH, which fails
# with $STUB_ERROR the first $STUB_FAILS times. sleep only logs.
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
mkdir -p "$T/bin"
cat >"$T/bin/gradle" <<'STUB'
#!/bin/sh
echo "gradle $*" >>"$STUB_LOG"
[ "$(grep -c '^gradle' "$STUB_LOG")" -gt "$STUB_FAILS" ] && exit 0
echo "$STUB_ERROR" >&2
exit 3
STUB
printf '#!/bin/sh\necho "sleep $*" >>"$STUB_LOG"\n' >"$T/bin/sleep"
chmod +x "$T/bin/gradle" "$T/bin/sleep"
export PATH="$T/bin:$PATH" STUB_LOG="$T/log"

fail=0
expect() { # NAME FAILS ERROR STATUS RUNS
    : >"$STUB_LOG"
    STUB_FAILS=$2 STUB_ERROR=$3 "$ROOT/scripts/gradle-retry.sh" a "b c" >/dev/null 2>&1
    status=$?
    if [ "$status" -eq "$4" ] && [ "$(grep -cx 'gradle a b c' "$STUB_LOG")" -eq "$5" ]; then
        echo "ok   $1"
    else
        echo "FAIL $1"
        fail=1
    fi
}
# The first text is from a CI run in which the plugin portal had a momentary fault.
plugin="Plugin [id: 'org.gradle.toolchains.foojay-resolver-convention', version: '1.0.0'] was not found in any of the following sources:"
expect "success runs once" 0 "" 0 1
expect "a plugin not found is tried again" 1 "$plugin" 0 2
expect "a dependency not resolved is tried again" 2 "Could not resolve com.example:a:1." 0 3
expect "the last failure is reported" 9 "$plugin" 3 4
expect "a compile error is not tried again" 1 "e: file:///a.kt:1:1 Unresolved reference 'b'." 3 1
expect "a failing task is not tried again" 1 "Execution failed for task ':app:lint'." 3 1
exit "$fail"
