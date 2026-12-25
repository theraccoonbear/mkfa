# ADR-0002: Land and owner lookups go through the backend, and no match is "unknown"

- **Status:** Accepted, with an exception for the browser build in ADR-1058 and for the Android app in ADR-1094
- **Date:** 2026-12-24

## Context

Public land and parcel ownership come from many services with different fields, coverage and terms. Tried on 2026-12-24: the USGS PAD-US service identified Arches National Park and Devil's Lake State Park, and Wisconsin's statewide parcels returned owner names there. PAD-US returned nothing for the Wisconsin State Capitol, which is state-owned. No free nationwide owner source was found.

## Decision

The app calls only our backend, which has one adapter per source and handles caching and keys. Every answer carries its source and the source's date. No match is reported as "unknown", never as "private".

## Consequences

Sources can be added or replaced without an app release. Owner coverage grows state by state. Each source's terms are checked and recorded before it ships.
