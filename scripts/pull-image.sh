#!/usr/bin/env bash
# Make an image pinned by digest available locally and print the reference to
# use for it. Anonymous pulls are limited per address, so the registries that
# serve the same images are tried in turn (ADR-1024). The engine verifies the
# digest, so it does not matter which one answers.
#
# An image is known locally only under the registry it was pulled from: use the
# printed reference, not the argument.
#
# Usage: scripts/pull-image.sh REPOSITORY@sha256:DIGEST
set -euo pipefail
[[ $# -eq 1 && $1 =~ ^([a-z0-9][a-z0-9._/-]*)@(sha256:[0-9a-f]{64})$ ]] ||
    { echo "usage: scripts/pull-image.sh REPOSITORY@sha256:DIGEST" >&2; exit 2; }
repo=${BASH_REMATCH[1]} digest=${BASH_REMATCH[2]}
# shellcheck source-path=SCRIPTDIR
. "$(dirname "$0")/engine.sh"
for registry in public.ecr.aws/docker mirror.gcr.io docker.io; do repo=${repo#"$registry/"}; done
case $repo in
    library/*) registries=(public.ecr.aws/docker mirror.gcr.io docker.io) ;;
    *.*/*) echo "pull-image: no other registry is known for $1" >&2; exit 2 ;;
    */*) registries=(mirror.gcr.io docker.io) ;; # ECR Public has only the official images
    *) echo "pull-image: write $1 as library/$1" >&2; exit 2 ;;
esac

for registry in "${registries[@]}"; do
    if engine image inspect "$registry/$repo@$digest" >/dev/null 2>&1; then
        echo "$registry/$repo@$digest"
        exit
    fi
done
for wait in 0 10 30 60; do
    sleep "$wait"
    for registry in "${registries[@]}"; do
        if engine pull -q "$registry/$repo@$digest" >&2; then
            echo "$registry/$repo@$digest"
            exit
        fi
        echo "pull-image: no $repo from $registry" >&2
    done
done
echo "pull-image: every registry refused $repo@$digest: ${registries[*]}" >&2
exit 1
