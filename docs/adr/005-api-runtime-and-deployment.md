# ADR 005: API runtime and deployment

## Status

Accepted — 2026-08-09

## Context

The primary application service owns session state transitions, learner context assembly, AI orchestration, evidence validation, and auditable memory updates. These responsibilities need a conventional long-lived TypeScript runtime, explicit REST contracts, local integration testing, and predictable deployment behavior. Supabase remains the managed data platform, but Edge Functions should not become the container for the whole Learning Orchestrator.

## Decision

- Implement the primary API/BFF as an independent Node.js 24 LTS TypeScript service.
- Expose versioned REST/JSON endpoints under `/v1`.
- Deploy the service as a stateless container on Google Cloud Run.
- Use Supabase for Postgres, Auth, Storage, and applicable Realtime capabilities.
- Use Supabase Edge Functions only for small auxiliary hooks or scheduled integrations where running next to Supabase is useful.
- Verify Supabase access tokens in the Node service and enforce authorization again at the data boundary.
- Persist ScenarioSession state, idempotency keys, execution provenance, and asynchronous job state outside Cloud Run process memory.
- Use the latest stable dependency version compatible with the selected stable platform baseline at the time each dependency is introduced. Pin resolved versions with a committed lockfile and exclude preview/canary releases.

## Consequences

- The Learning Orchestrator is independently deployable and testable.
- Cloud Run autoscaling does not become application-session state; reconnects may land on another instance.
- REST remains the application API even though realtime media flows directly between the mobile client and provider after the REST service initializes the call from the client's SDP offer and returns the SDP answer.
- Database connections must use the Supabase connection mode selected for Cloud Run and enforce a bounded per-instance pool.
- WebSocket proxying remains possible, but it is not the default because Cloud Run WebSockets are request-timeout-bound and would add another media hop.
- Edge Functions cannot contain duplicate learning rules; shared domain behavior remains in workspace packages used by the Node service.
