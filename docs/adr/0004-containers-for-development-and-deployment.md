# ADR-0004: Containers for development and deployment

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

The development host has an old Node and should need nothing beyond Docker. The backend's host is not chosen yet, so nothing may depend on one provider.

## Decision

Development: every toolchain runs in an image pinned by digest, the same locally and in CI (`node.ref`, `scripts/dev.sh`); the Android toolchain gets its own pinned image. Deployment: the backend ships as one multi-stage, non-root image with a health check, configured only by environment variables, with migrations as a command of the same image. `docker compose` runs the backend with PostGIS for development and is the reference deployment. CI builds that image and tests against it, not only against the source.

## Consequences

Any host that runs containers can run the backend. iOS is the exception: Apple's tools run only on macOS, so iOS builds use macOS runners in CI.
