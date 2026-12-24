# ADR-1007: Backend runs TypeScript directly, plain SQL through postgres.js, own migration runner

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

ADR-0004 fixes the shape of the backend: one image, environment variables only, migrations as a command of that image. Open were the build step, the database client and the migration tool. PostGIS queries are easiest to read and check as SQL.

## Decision

**Runtime.** Node runs the TypeScript sources by stripping types; there is no compile step and no build output. `erasableSyntaxOnly` makes the type checker refuse syntax that this cannot run. The image uses the Node digest of `node.ref`, and a test keeps the two equal.

**Queries.** Plain SQL through [postgres.js](https://github.com/porsager/postgres) tagged templates, which send values as parameters. It has no dependencies, ships its types, and has the connect and query timeouts readiness needs. `pg` brings several packages plus separate types; query builders and ORMs hide the SQL.

**Migrations.** Files `server/migrations/NNNN-name.sql`, applied in order by a small runner (`server/src/migrations.ts`), each in its own transaction under an advisory lock, so two runs at once are safe. `schema_migrations` records name and checksum; an applied file that later changes is refused. There are no down migrations: a mistake is corrected by a new one.

**Configuration.** The standard `PG*` variables rather than a URL, so that a password needs no escaping. `migrate` can be given a more privileged user than `serve`, which then needs read access to `schema_migrations`.

**Health.** `/livez` answers while the process runs. `/readyz` also needs the database and every migration in the image; migrations the image does not know are ignored, so old and new versions can overlap during a deployment.

**Logs.** JSON lines with the route pattern instead of the URL, and errors without their message, because messages quote bodies and row values. Only `SafeError`, for messages written in our code without data, keeps its text.

## Consequences

- Statements that cannot run in a transaction, such as `create index concurrently`, need an extension of the runner.
- An unexpected error is diagnosed from its code and stack, not its message.
- Code that logs its own fields must still leave out positions and tokens; nothing filters those.
- In the compose stack `migrate` connects as the database superuser, which enabling PostGIS requires there; `serve` has its own role (ADR-1017).
- The PostGIS image is published for amd64 only; on other machines it runs emulated or is replaced by another PostGIS server.
