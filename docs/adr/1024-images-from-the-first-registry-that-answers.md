# ADR-1024: Images come by digest from the first registry that answers

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

ADR-0004 pins every image by digest. The pulls are anonymous, and registries limit those by address, which GitHub's runners share with strangers: ECR Public refused all four attempts of a CI job, so waiting and asking again does not help. The same digests are served by mirror.gcr.io and Docker Hub.

A reference by digest names its registry. Tried on 2026-12-24 with Docker 29.1.3, an image pulled from mirror.gcr.io and the registries then blocked:

| Address | containerd image store | overlay2 image store |
|---|---|---|
| Name it was pulled by, with digest | found | found |
| ECR Public's name, same digest | not found | not found |
| Digest alone | found | not found |

## Decision

`scripts/pull-image.sh` takes a repository and digest, looks for the image locally under each registry's name, then asks ECR Public, mirror.gcr.io and Docker Hub in turn, for at most four rounds. It prints the reference that works, and callers use that one. Docker verifies the digest, so the registry need not be trusted.

`scripts/compose.sh` passes the references of the Node and PostGIS images to `compose.yaml` as variables. The defaults there and in `server/Dockerfile` hold the digests, so a plain `docker compose` or `docker build` works without the script, but also without the fallback.

## Consequences

- Another image needs a repository that mirror.gcr.io or Docker Hub also serves, or the script refuses it.
- With Docker's classic builder, building `server/Dockerfile` always asks ECR Public, because it also builds the unused default stage. BuildKit, which compose uses, skips it.
- When the database image comes from another registry than before, `up` recreates the container; the volume stays.
