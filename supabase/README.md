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

The local API listens on `http://127.0.0.1:54331`; PostgreSQL remains on
`54322`. Port `54321` conflicts with an existing PostgreSQL listener on the
Windows development host. That conflict resets HTTP requests and causes the
CLI's REST readiness check to time out even when PostgREST is healthy inside
Docker. Keep local clients aligned with `[api].port` in `config.toml`.
`npm run test:storage` reads local credentials from `supabase status`; it does
not use cloud credentials. A normal `supabase start` must pass health checks.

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

## Hosted signup confirmation email

`templates/confirmation.html` contains the branded confirmation email. Keep
`{{ .ConfirmationURL }}` in both links: Supabase generates the verification URL
and verifies the email before redirecting. `auth-email-settings.json` selects
`vmate://` as the hosted redirect, which opens the installed Android app. Users
then sign in with their email and password. Open the email on the phone with
vmate installed; a desktop without an app handler cannot open this destination.

Preview or apply the hosted settings from the repository root:

```powershell
node scripts/configure-auth-email.mjs
node scripts/configure-auth-email.mjs --apply
```

If Supabase rejects template customization on a free project using its default
email provider, configure custom SMTP or upgrade the project before applying
the template. The redirect can be applied independently:

```powershell
node scripts/configure-auth-email.mjs --apply --redirect-only
```

Applying requires a Supabase personal access token in `SUPABASE_ACCESS_TOKEN`
(the process environment or ignored `.env.cloud`). A service-role key cannot
manage Auth configuration. The script reads the project from `.env.cloud`,
updates only the confirmation subject/template and redirect settings, removes
loopback destinations from the hosted allow list, and reads back the result.
These files alone do not update the hosted project. Do not push the local
`config.toml` to apply this change: its local URLs and development confirmation
settings are intentionally different. Request a fresh confirmation email after
applying; previously issued emails retain their original links.

## Local commands

From the repository root, with Docker running:

```powershell
npm run db:start
npm run db:reset
npm run test:db
npm run db:stop
```

Backend services connect using least-privilege database identities stored in Secret Manager. Mobile clients use the Supabase anon key and owner-scoped read policies; privileged server writes go through the API. Do not commit database passwords, service-role keys, access tokens, dumps containing learner data, or generated connection files.
