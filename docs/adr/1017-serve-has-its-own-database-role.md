# ADR-1017: `migrate` creates the database role of `serve` and grants its rights

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

`serve` connected as the database superuser (ADR-1007), so a flaw in it could change or drop the schema. It needs a role of its own, on existing volumes and on managed PostgreSQL as well, where the administrator is not a superuser and init scripts of the database image do not exist.

## Decision

**Setup.** Every run of `migrate` creates or updates the role named by `SERVE_USER`, with `SERVE_PASSWORD`, before it applies migrations. A deployment therefore upgrades an old volume and changes the password by itself. Both variables are required.

**Password.** `migrate` sends PostgreSQL the SCRAM-SHA-256 verifier, not the password, because servers can log statements.

**Grants.** In the same transaction as each migration, `migrate` sets the role's rights on everything in the schema `public`: read and write on tables and views, use of sequences, read only on `schema_migrations`. Objects of extensions are left alone. Migrations contain no grants. Default privileges were rejected: they miss tables that already exist or were restored without their grants, and they would also cover PostGIS's own tables.

**Check.** `migrate` fails, and rolls back, when the role has attributes such as superuser, is a member of another role, owns anything, or can create objects in the schema or database, temporary tables included. PostgreSQL only warns when a revoke has no effect.

## What a managed host has to allow

- The role that runs `migrate` has `CREATEROLE`, and administers the `SERVE_USER` role if that already exists. Creating it through `migrate` ensures this.
- It owns the database, so that it can take `CREATE` and `TEMPORARY` from `PUBLIC`.
- It may enable PostGIS, or the host has enabled it.
- `ALTER ROLE ... PASSWORD` accepts a SCRAM-SHA-256 verifier. [Neon does not](https://neon.com/docs/manage/roles), so it is not supported.

`make stack-test` runs `migrate` as such an administrator. No real managed host has been tried.

## Consequences

- A grant or revoke for this role in a migration is undone by the next run. A table that needs other rights is an exception in `server/src/serve-role.ts`, as `schema_migrations` is.
- Tables belong in `public`. One in another schema gets no grants, and `make stack-test` fails.
- Revoking from `PUBLIC` also affects other roles in the same database.
- Before the first `migrate` the role does not exist, so `/readyz` reports `database`, not `migrations`.
- Between a password change and the restart of `serve`, the old process keeps its open connections but cannot open new ones.
- Renaming `SERVE_USER` leaves the old role in place, to be dropped by hand.
