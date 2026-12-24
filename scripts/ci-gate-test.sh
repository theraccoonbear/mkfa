#!/usr/bin/env bash
# Tests of scripts/ci-gate.sh.
set -uo pipefail
GATE=$(cd "$(dirname "$0")" && pwd -P)/ci-gate.sh
fail=0
expect() { # STATUS NAME ARG...
    want=$1 name=$2
    shift 2
    "$GATE" "$@" >/dev/null 2>&1
    if [ "$?" -eq "$want" ]; then echo "ok   $name"; else echo "FAIL $name"; fail=1; fi
}
expect 2 "no jobs is a usage error"
expect 0 "all succeeded" a=success b=success
for r in failure cancelled skipped ""; do expect 1 "result '$r' fails" a=success "b=$r"; done
exit "$fail"
