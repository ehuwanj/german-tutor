# Supabase data adapter

`@ai-tutor/data-supabase` is the Supabase/Postgres persistence adapter for the application ports. SQL migrations are the only schema
authority. `src/database.ts` is the maintained query-type projection of that
migration; it must change in the same pull request as any table or column used by
the adapter. Kysely never creates or migrates schema.

## Architecture

| File | Purpose |
| --- | --- |
| `database.ts` | Kysely database types and connection construction. |
| `repositories.ts` | Owner-scoped queries and persistence operations. |
| `learning-commit.ts` | Atomic commit of analysis, evidence, feedback, review, derived state, audit, and session transition. |
| `command-idempotency.ts` | Serialized idempotent mutation execution. |

```text
application port
  -> ownership/idempotency checks
  -> Kysely query or PostgreSQL transaction
  -> migration-defined constraints and grants
  -> typed result
```

All user-owned repository methods require an `OwnershipContext`. The learning
commit uses one PostgreSQL transaction for analysis, evidence, feedback, review,
derived skill/vocabulary/error state, audit rows, and the session transition.
Duplicate analysis versions are absorbed by the database unique constraint;
duplicate API commands are serialized with a transaction-scoped advisory lock.

## Local verification

Docker must be running. From the repository root:

```text
npm run db:start
npm run test:step4
npm run test:step5
```

For database-only development where the full local stack is unhealthy, start
PostgreSQL with:

```text
npx supabase start -x gotrue,realtime,storage-api,imgproxy,kong,mailpit,postgrest,postgres-meta,studio,edge-runtime,logflare,vector,supavisor
```

The reset recreates the database from empty before pgTAP runs constraint,
trigger, ownership, RLS, role-grant, and private-Storage tests.

## Production identities

Infrastructure provisioning creates separate login credentials in Google
Secret Manager and grants exactly one migration-defined `NOLOGIN` capability
role:

| Identity | Database role | Purpose |
|---|---|---|
| Cloud Run API | `app_api` | Request workflows and feedback ratings |
| Cloud Tasks/Scheduler | `app_background` | Analysis, reconciliation, notifications |
| Retention/deletion worker | `app_deletion` | Audio, transcript, quarantine, and operational-data expiry |

No application connects as `postgres` or through a Supabase `service_role`
JWT. Both database roles use `BYPASSRLS`; client RLS is therefore not a backend
authorization boundary. Every repository query must include the authenticated
or job `user_id`. Composite foreign keys also prevent parent/child ownership
mismatches if an ownership predicate is accidentally omitted.

`app_deletion` is the only identity allowed to purge retention-bound data. It
can append immutable `deletion_audit` lifecycle events, but cannot update
learner state, feedback, or existing audit events. One `request_id` connects the
requested/in-progress/completed-or-failed events without rewriting history.

The mobile client receives only the anon key. `authenticated` has owner-scoped
read access and no writes. Feedback content and ratings can only be changed
through the Node REST API.

## Private audio

`learner-audio` is private and has no direct authenticated object policy. The
server-only Storage adapter uploads, deletes, and issues single-purpose signed
URLs. URL expiry must be between 1 and 300 seconds, and signed URLs must never be
logged. Object keys use `{userId}/{audioAssetId}/{filename}` and the API checks
the authenticated owner before signing.
