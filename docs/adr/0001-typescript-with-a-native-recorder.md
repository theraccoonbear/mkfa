# ADR-0001: TypeScript everywhere except a native GPS recorder

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

The app records routes on iOS and Android, often with the screen locked for hours. Losing part of a recording is the worst failure it can have. JavaScript can be suspended, stalled by UI work, or crash.

## Decision

React Native with Expo development builds, MapLibre Native for the map. Recording is an Expo module of our own in Swift and Kotlin that writes each point to on-device SQLite before anything else sees it. JavaScript reads that database and never sits between the GPS and storage. Route logic lives in `packages/core`, shared by app and backend.

## Consequences

Two small native code bases to maintain. A web-wrapper app and JavaScript-side recording are ruled out.
