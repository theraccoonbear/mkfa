#!/usr/bin/env bash
# Judge and smooth the fixes of a GPX file (ADR-1074, ADR-1099) and print the
# result in numbers. The file is read by a container without network; nothing
# leaves this machine.
#
# Usage: scripts/judge-gpx.sh [-w] FILE
#   -w  also write the corrected route to FILE's name with .judged.gpx, beside it
set -eu
write=
if [ "${1:-}" = -w ]; then write=--write; shift; fi
[ "$#" -eq 1 ] && [ -f "$1" ] || { echo "usage: scripts/judge-gpx.sh [-w] FILE" >&2; exit 2; }
ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
FILE=$(realpath "$1")
IMAGE=$("$ROOT/scripts/pull-image.sh" "$(cat "$ROOT/node.ref")")
judge() {
  docker run --rm --init --network=none --user "$(id -u):$(id -g)" \
      --mount "type=bind,src=$ROOT,dst=/mkfa,readonly" \
      --mount "type=bind,src=$FILE,dst=/route.gpx,readonly" \
      "$IMAGE" node /mkfa/packages/core/tools/judge-gpx.ts /route.gpx $write </dev/null
}
if [ -z "$write" ]; then
  judge
else
  out=${FILE%.gpx}.judged.gpx
  [ ! -e "$out" ] || { echo "$out exists already" >&2; exit 1; }
  trap 'rm -f "$out.part"' EXIT
  judge >"$out.part"
  mv "$out.part" "$out"
  echo "written: $out" >&2
fi
