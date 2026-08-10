# Supabase data adapter

Supabase/Postgres persistence boundary. SQL migrations are the only schema
authority; Kysely repositories begin in Step 5.

## Local verification

Docker must be running. From the repository root:

```text
npm run db:start
npm run test:step4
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
