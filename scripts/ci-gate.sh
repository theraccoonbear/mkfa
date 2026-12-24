#!/usr/bin/env bash
# The "gate" job of .github/workflows/ci.yml: every needed job must have
# succeeded. A skipped or cancelled job fails the gate.
#
# Usage: scripts/ci-gate.sh JOB=RESULT ...
set -eu
[ "$#" -gt 0 ] || { echo "usage: scripts/ci-gate.sh JOB=RESULT ..." >&2; exit 2; }
bad=0
for a in "$@"; do
    case $a in
        ?*=success) echo "ok   $a" ;;
        *) echo "FAIL $a"; bad=1 ;;
    esac
done
exit "$bad"
