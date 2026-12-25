# ADR-1003: GPX is read with a small strict XML reader of our own

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

GPX files come from strangers and are read on the phone, so the XML reader must be strict, bounded and fast on Hermes, and use neither `DOMParser` nor Node built-ins. Candidates were tried on 2026-12-24 with about 45 well-formed and malformed inputs, and timed on a synthetic track of 8,000 points on the Hermes command-line engine (release 0.13.0, on the development host).

| Candidate | Result |
|---|---|
| `@rgrove/parse-xml` 5.2.0 | Strict, but quadratic on Hermes: 3.0 s for 4,000 points, 14.5 s for 8,000 |
| `saxes` 6.0.0 | Repository archived |
| `sax` 2.0.0 | Does not load on Hermes: needs `WritableStream` |
| `sax` 1.8.1 | Accepts repeated attributes, two root elements, control characters |
| `@xmldom/xmldom` 0.9.12 | Accepts unquoted attributes, bare `&`, control characters |
| `slimdom` 4.3.5 | Strict, 2.3 s, but expands entities declared in the file, builds a whole tree, last release in April 2024 |

## Decision

`packages/core/src/xml.ts` reads the part of XML 1.0 that GPX needs, with no runtime dependency. A DOCTYPE is refused, so a file cannot declare entities, external or not. It can read in steps, so that the app answers in between (ADR-1042); a tag, which is read in one go, has at most 100,000 characters. The file length, nesting depth, attributes per element, and number of tracks, segments and points are limited.

Its verdicts and content are tested against libxml2, and written files are validated with it against the official GPX 1.1 schema, through `xmllint-wasm` (MIT, development only, runs without network).

Reading departs from the schema in two ways, because the meaning is clear: numbers may have an exponent, and longitude 180 is accepted. It is written as -180, since the schema excludes 180. A time without a zone is read as UTC. GPX 1.0 is refused. Characters that XML cannot hold are written as U+FFFD.

## Consequences

About 260 lines of parser to maintain. The same 8,000 points take 1.3 s on Hermes, and time grows linearly with file size. Files with a DOCTYPE are refused even when harmless. If a maintained parser that is strict and linear on Hermes appears, it can replace `xml.ts` behind the same tests.
