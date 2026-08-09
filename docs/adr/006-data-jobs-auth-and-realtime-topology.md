# ADR 006: Data, jobs, authorization, and realtime topology

## Status

Accepted — 2026-08-09

## Context

ADR 005 selected an independent Node.js REST service on Cloud Run with Supabase as the managed data platform. Four implementation boundaries remained open: database transaction ownership, asynchronous delivery, authorization enforcement, and realtime audio routing. Implementing more than one primary path would add complexity to the first vertical slice and make idempotency, testing, and operations harder to reason about.

## Decision

### Data access

Use Kysely with a PostgreSQL driver through a bounded Supabase pooler connection. Supabase SQL migrations remain the schema source of truth. Kysely is a typed query layer, not a second migration authority.

Persistent learning updates use explicit TypeScript-owned transactions. Database constraints, stable idempotency keys, and append-only mutation audit records protect replay and partial failure behavior.

### Authorization

The Node service verifies Supabase access tokens through JWKS and performs application-level resource authorization. PostgreSQL RLS remains enabled and tested for direct authenticated Supabase access. A privileged Kysely connection may bypass RLS, so backend protection relies on least-privilege credentials, explicit ownership predicates, database constraints, audit, and adversarial tests. Background tasks use a separately scoped identity and explicit job context.

### Asynchronous jobs

Use Google Cloud Tasks for retryable, at-least-once delivery to authenticated internal Cloud Run REST endpoints. Use Cloud Scheduler for bounded periodic sweep/enqueue operations. All task handlers are idempotent and record execution attempts. Supabase Edge Functions, `pg_cron`, and `pgmq` are not a parallel primary queue.

### Realtime media

The mobile app sends its SDP offer to the Node REST API, which initializes the call through OpenAI's unified `/v1/realtime/calls` endpoint with trusted configuration and returns the SDP answer. Media then flows directly between the app and OpenAI; Cloud Run does not proxy raw audio. The app receives no standard provider key or reusable client secret. Provider behavior remains behind adapters to preserve migration to ElevenLabs.

## Consequences

- Learning rules and transaction orchestration stay testable in TypeScript.
- Cloud Run database pools must be small, bounded, and considered together with maximum instance count and Supabase connection limits.
- Authorization requires service-level ownership tests plus separate RLS integration tests for direct client access; RLS is not overstated as protection from a bypass-role query.
- Cloud Tasks delivery is at least once; idempotency is mandatory rather than optional.
- Direct WebRTC minimizes media latency and Cloud Run bandwidth, but mobile development builds must validate SDP initialization, reconnect, interruption, event provenance, and modified-client behavior.
- A future backend audio proxy, database-RPC-centered model, or Supabase-native job system requires a new ADR and evidence that the added path solves a demonstrated problem.
