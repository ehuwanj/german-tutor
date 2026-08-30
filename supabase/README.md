# Supabase project

This directory is the database and local Supabase infrastructure authority. It contains CLI configuration, ordered PostgreSQL migrations, seed data, and pgTAP security/schema tests. The hosted Supabase project supplies PostgreSQL and authentication; the server API runs separately on Google Cloud Run.

## Contents

| Path | Purpose |
| --- | --- |
| `config.toml` | Local Supabase service configuration. |
| `migrations/` | Ordered, append-only schema, constraints, RLS, roles, grants, jobs, and retention changes. |
| `manual/` | Explicitly invoked administrative SQL. Supabase CLI migration commands do not execute these files. |
| `seed.sql` | Repeatable local reference/development seed data. |
| `tests/` | pgTAP schema, RLS, and privileged-role verification. |

`.temp/` and `.branches/` are Supabase CLI working state, not authored architecture.

## Change workflow

```text
create a new migration
  -> update adapter query types/repositories in the same change
  -> reset an empty local database
  -> apply all migrations and seed data
  -> run pgTAP and adapter integration tests
  -> review grants, RLS, ownership, retention, and rollback risk
  -> apply to staging before production
```

Never rewrite a migration already applied to a shared environment; add a new migration. Migrations are the schema authority—Kysely types and application code do not create tables.

`manual/purge_prelaunch_application_data.sql` is an intentionally destructive,
one-time pre-launch reset for the 40-Scenario catalog replacement. It is not a
migration and is never executed by `supabase db reset`, `supabase db push`, or
the test-database migration runner. Invoke it explicitly against the intended
database, apply it to staging first, verify that the application tables are
empty, and then run the content seeder so only the replacement catalog is
activated. It removes every application-owned row but preserves `auth.users`.

## Local commands

From the repository root, with Docker running:

```powershell
npm run db:start
npm run db:reset
npm run test:db
npm run db:stop
```

Backend services connect using least-privilege database identities stored in Secret Manager. Mobile clients use the Supabase anon key and owner-scoped read policies; privileged server writes go through the API. Do not commit database passwords, service-role keys, access tokens, dumps containing learner data, or generated connection files.
