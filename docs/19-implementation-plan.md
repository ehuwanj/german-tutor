# Phase 1 Vertical Slice Implementation Plan

## 1. Objective

Deliver one production-shaped learning loop:

```text
sign in and onboarding
→ baseline speaking sample
→ recommended Scenario
→ multi-turn spoken roleplay
→ focused feedback
→ targeted spoken retry
→ evidence-backed learner-state update
→ due review item
→ next recommendation influenced by prior evidence
```

The slice must preserve actual learner speech, focused feedback, retry/reuse, learning-only memory, provenance, and idempotent/auditable persistent updates.

## 2. Confirmed baseline

- Mobile: latest stable Expo compatibility set; at plan creation this is Expo SDK 56, React Native 0.85, and React 19.2.
- Backend: Node.js 24 LTS, strict TypeScript, ESM.
- API: versioned REST/JSON under `/v1`, with OpenAPI generated from runtime schemas.
- Deployment: Google Cloud Run for the Node service; Supabase for Postgres, Auth, and Storage; Edge Functions are auxiliary.
- Voice: OpenAI Realtime behind `RealtimeVoiceProvider`; direct client WebRTC is the recommended first transport.
- Fallback: push-to-talk through the same normalized utterance boundary.
- Assessment: separate structured-output model call; realtime output cannot directly mutate learner memory.
- Dependencies: newest stable compatible release when introduced, committed lockfile, no preview/canary packages.

Exact package versions are resolved and locked during scaffolding rather than copied indefinitely from this document.

## 3. Repository shape

```text
apps/
  mobile/                 Expo application
  api/                    Cloud Run Node.js REST service
packages/
  domain/                 pure entities, state machines, learning rules
  contracts/              Zod REST, AI, and event schemas; generated OpenAPI
  application/            use cases, ports, Learning Orchestrator
  providers-openai/       OpenAI adapters
  data-supabase/          repositories, transactions, storage adapter
  observability/          logging, trace, and metric ports
content/scenarios/        versioned authored Scenario definitions
supabase/migrations/      schema, RLS, functions, retention support
```

Dependencies point inward. Domain and application packages must not import vendor SDKs.

## 4. Implementation phases

### Phase A — Workspace and quality foundation

1. Create `apps/api` and replace the mobile placeholder with an Expo SDK 56 app using Expo Router and a development build.
2. Select one workspace package manager, commit one lockfile, and declare Node 24 in `engines` and CI.
3. Enable strict TypeScript project references and explicit package exports.
4. Add formatting, linting, Vitest, typecheck, content validation, immutable install, and dependency audit to CI.
5. Add environment-schema validation; fail API startup for missing secrets and expose only explicitly public mobile variables.
6. Add local, development, staging, and production configuration without embedding secrets in images or mobile bundles.

Exit: fresh checkout passes all checks; mobile development build launches; API container serves liveness/readiness; no provider secret reaches the app bundle.

### Phase B — Contracts and domain rules

1. Organize domain aggregates for ScenarioDefinition, ScenarioSession, learner memory, evidence, feedback, review, and mission planning.
2. Define the complete ScenarioSession transition table and pure transition functions.
3. Define normalized learner/tutor utterance, transcript, hint, interruption, provider-error, reconnect, and completion events.
4. Define Zod schemas for REST inputs/outputs, realtime session configuration, post-session analysis, evidence candidates, feedback, and retry assessment.
5. Add `schemaVersion`, `promptVersion`, `modelId`, confidence, provenance, and idempotency fields at derived-data boundaries.
6. Generate OpenAPI from the same schemas used for runtime validation.
7. Test every valid and invalid transition, including duplicate commands, abandonment, technical failure, reconnect, retry, and completion.

Exit: domain tests run without UI/provider code; a Scenario cannot complete without meaningful spoken turns and retry policy; duplicate commands cannot duplicate evidence.

### Phase C — Supabase production data boundary

1. Link users to `auth.users` and add foreign keys.
2. Enable RLS on every user-owned table and test owner, non-owner, and anonymous direct-client access. Separately test the privileged backend/background roles for least privilege and mandatory service-layer ownership checks.
3. Add stabilized check constraints/enums and `updated_at` triggers.
4. Add append-only AI execution and learner-state mutation audit records.
5. Add unique idempotency constraints for commands, analyses, evidence, review creation, and one DailyMission per local date.
6. Implement repositories and one explicit transaction for validated analysis, evidence application, learner-state mutation, and review creation.
7. Implement account deletion and separate retention policies for audio, transcripts, and derived evidence.
8. Use private Storage buckets and short-lived signed URLs.
9. Configure a bounded Cloud Run database pool through the selected Supabase pooler mode; test exhaustion and reconnect.

Exit: cross-user access fails; replayed analysis causes no duplicate mutation; mid-transaction failure leaves state unchanged; audio deletion is idempotent and audited.

### Phase D — REST API and authentication

1. Scaffold the API with schema validation, structured errors, request IDs, redacted logs, graceful shutdown, and health probes.
2. Verify Supabase JWTs through JWKS and enforce object ownership.
3. Implement initial endpoints:
   - `POST /v1/onboarding`
   - `POST /v1/baseline-sessions`
   - `GET /v1/daily-missions/today`
   - `GET /v1/scenarios/recommendations`
   - `POST /v1/scenario-sessions`
   - `GET /v1/scenario-sessions/{id}`
   - `POST /v1/scenario-sessions/{id}/commands/{command}`
   - `POST /v1/scenario-sessions/{id}/realtime-call` (SDP initialization)
   - `POST /v1/scenario-sessions/{id}/utterances`
   - `POST /v1/scenario-sessions/{id}/usage`
   - `GET /v1/scenario-sessions/{id}/feedback`
   - `GET /v1/entitlements`
   - `POST /v1/scenario-sessions/{id}/retry-attempts`
   - `GET /v1/review-items/due`
   - `POST /v1/review-items/{id}/attempts`
   - `GET /v1/progress/summary`
4. Require `Idempotency-Key` for retriable mutations.
5. Use cursor pagination and stable error codes; never expose database rows directly as API contracts.
6. Rate-limit session creation and backend-mediated Realtime call initialization per user and IP.

Exit: OpenAPI/contract tests cover all endpoints; authorization attacks fail; retry after a lost response does not duplicate state.

### Phase E — Realtime voice and mobile session

1. Implement `RealtimeVoiceProvider` and the OpenAI adapter without exporting OpenAI SDK types.
2. Have the API accept the app's SDP offer and initialize the call through the provider's unified endpoint with the Scenario role, safe metadata, and allowed capabilities.
3. Return the SDP answer and connect media directly through WebRTC; the standard provider key and trusted configuration stay server-side.
4. Normalize provider events before application use. Persist finalized transcript/turn evidence, not raw provider events as domain state.
5. Implement explicit microphone, listening, AI-speaking, interruption, reconnect, and technical-failure states.
6. Count meaningful spoken turns only from finalized learner speech passing minimum duration/content checks; text remains a distinct modality.
7. Implement push-to-talk through the same utterance boundary.
8. Add provider contract fixtures covering connect, configure, learner turn, tutor turn, interrupt, final transcript, error, and close so ElevenLabs can later satisfy the same contract.

Exit: at least four meaningful spoken turns work; interruption stops playback; reconnect preserves session correctness; a fake provider requires no domain/UI state-machine changes.

### Phase F — Analysis, feedback, and retry

1. Build minimal learning context from Scenario objective, relevant skills, due review, vocabulary, and correction preference.
2. Run structured post-session analysis separately from realtime conversation.
3. Validate task success, one strength, top one to three improvements, natural alternatives, evidence candidates, and retry prompt.
4. Reject or quarantine invalid, low-confidence, unsupported, or privacy-violating candidates.
5. Persist ErrorOccurrence as evidence; aggregate ErrorPattern only through deterministic rules over independent evidence.
6. Apply mastery and vocabulary updates through transparent pure functions in one audited transaction.
7. Present feedback and record a spoken retry outcome before normal completion.
8. Implement Helpful, Not helpful, and This was not an error; disputed feedback cannot strengthen a persistent pattern.

Exit: every feedback item has evidence/provenance; one error does not become a persistent weakness; feedback produces a spoken retry and review item; replay is idempotent.

### Phase G — Review, recommendation, and progress

1. Implement initial deterministic review spacing: same session, then 1, 3, 7, and 14 days, adjusted by evidence strength and hints.
2. Rank recommendations by goal relevance, due targets, weakness priority, production need, novelty, repetition penalty, difficulty, and duration.
3. Generate “Why this?” from selected scoring factors, not unsupported free-form model reasoning.
4. Reflect speaking minutes, scenario history, error trends, active vocabulary evidence, and next review in progress.
5. Prove the second recommendation changes because of first-session evidence.

Exit: one session creates due review; later unassisted production advances it and can improve an ErrorPattern; UI avoids fake precision when confidence is low.

### Phase H — Daily mission and operations

1. Generate exactly one DailyMission per learner local date.
2. Add opt-in notification window, quiet hours, one-per-day default, deep link, dismissal, and reduced cadence after repeated ignores.
3. Implement the selected queue/scheduler option for analysis, missions, notifications, and deletion.
4. Add Cloud Run container build, non-root execution, probes, graceful termination, bounded concurrency, min/max instances, and secret injection.
5. Measure voice latency, provider failures, validation failures, mutations, abandonment, notification conversion, and provider cost.
6. Add German B1/B2 voice benchmarks and golden pedagogical evaluation cases.
7. Run privacy deletion, backup/restore, load, reconnect, and failure-injection tests in staging.

Exit: the `AGENTS.md` definition of done passes in staging; jobs are idempotent; every analysis records provider/model/prompt/scenario versions; rollback needs no destructive migration.

## 5. Recommended implementation defaults

These choices fit the current project and do not need another product-level decision:

- API framework: Fastify for a small explicit schema-first REST service.
- Runtime schemas: Zod; generate OpenAPI from the same schemas.
- Mobile routing: Expo Router.
- Mobile server state: TanStack Query; use an explicit reducer/state machine for transient voice state.
- Tests: Vitest, Fastify injection for HTTP contracts, Supabase integration tests, and Maestro for the initial mobile flow.
- Logging: structured JSON with request/session correlation and strict secret/audio/transcript redaction.
- Dates: RFC 3339 UTC timestamps; local dates use `YYYY-MM-DD` plus IANA timezone.
- API evolution: additive changes within `/v1`; breaking changes require a new version or explicit compatibility migration.
- Realtime: direct mobile WebRTC after backend-mediated SDP initialization; Cloud Run does not proxy raw audio by default.

## 6. Selected owner decisions

Status: accepted on 2026-08-09. The selected combination is A1 + B1 + C1 + D1. The alternatives below remain as decision context, not parallel implementation paths.

### Decision A — Database access and transactions

**A1 — Kysely + PostgreSQL driver (selected)**

- Explicit SQL transactions through a bounded Supabase pooler connection.
- Kysely provides type-safe queries while Supabase migrations remain the schema source of truth.
- Best fit for auditable multi-table mastery/evidence updates and advanced Postgres constraints.
- Requires disciplined service authorization and RLS defense-in-depth tests.

**A2 — Supabase client/PostgREST + database RPC functions**

- Normal access uses user JWT and RLS; atomic learning updates run in versioned Postgres functions.
- Strong default RLS alignment and fewer direct connection concerns.
- Splits learning transaction behavior across TypeScript and PL/pgSQL, making tests and portability harder.

Decision: A1. Use TypeScript-owned transactions; retain A2 only as historical context.

### Decision B — Asynchronous jobs

**B1 — Google Cloud Tasks + Cloud Scheduler (selected)**

- Tasks invoke authenticated internal Cloud Run REST endpoints; Scheduler triggers bounded sweep/enqueue jobs.
- Managed retry, rate control, delayed delivery, IAM, and operational visibility.
- Adds Google Cloud services but matches the Cloud Run boundary.

**B2 — Supabase `pg_cron` + `pgmq`/queue table + auxiliary Edge Functions**

- Keeps scheduling and durable queue state close to Postgres.
- Lower platform spread.
- Requires more custom decisions for leasing, visibility timeout, retries, poison messages, and monitoring.

Decision: B1. Use managed Cloud Run delivery; do not build a parallel Supabase queue in Phase 1.

### Decision C — Authorization boundary

**C1 — Service authorization with RLS protecting direct client access (selected with A1)**

- Node verifies JWTs and authorizes resources. RLS protects direct authenticated Supabase access; a privileged Kysely connection is protected by least privilege, ownership predicates, constraints, audit, and adversarial tests rather than an overstated RLS guarantee.
- Supports efficient backend queries and explicit transactions.
- Requires strict connection-context reset and adversarial tests.

**C2 — User-JWT RLS for nearly all operations (recommended with A2)**

- Node forwards user identity through Supabase APIs; Postgres is the main row-authorization authority.
- Reduces missed ownership-predicate risk.
- Orchestration/background jobs need service-role or RPC exceptions, creating two access paths.

Decision: C1. Node authorization is primary; RLS remains valuable for direct client paths but is not described as protection from privileged backend queries. C2 remains historical context.

### Decision D — Realtime media topology

**D1 — Mobile-to-provider WebRTC (selected)**

- Node initializes the call through the provider's unified endpoint with trusted configuration and returns the SDP answer.
- Lowest media latency and no continuous audio through Cloud Run.
- Provider migration stays in mobile transport and server credential adapters.
- Requires validation in an Expo development build; initialize via backend-mediated SDP exchange so the app receives no reusable provider credential.

**D2 — Mobile-to-Cloud Run WebSocket proxy**

- Mobile speaks only to the project backend; backend connects to OpenAI/ElevenLabs.
- Centralizes provider protocol and policy enforcement.
- Adds latency, bandwidth cost, scaling/state synchronization, reconnect complexity, and Cloud Run request-timeout constraints.

Decision: D1. Backend audio proxying requires a future ADR demonstrating a policy or provider need.

## 7. Dependency upgrade policy

“Latest stable” is evaluated when introducing or intentionally upgrading a dependency, not on every build:

1. Resolve the latest non-prerelease version compatible with Node 24 and Expo SDK 56.
2. Install Expo native packages with `expo install` to preserve its compatibility set.
3. Commit the lockfile and use immutable CI installs.
4. Reject alpha, beta, canary, next, preview, and release-candidate versions.
5. Run unit, integration, mobile build, migration, provider-contract, and smoke tests before merging upgrades.
6. Automate patch/minor update pull requests; require explicit review and migration notes for majors.
7. Record AI model IDs/snapshots and prompt versions; a floating model alias is a benchmark input, not a silent production upgrade.

## 8. First implementation sequence

With Decisions A1, B1, C1, and D1 selected:

1. scaffold workspace, Node API, Expo development build, and CI;
2. implement contracts and ScenarioSession transition tests;
3. complete auth, RLS, audit, and idempotency migrations;
4. implement REST lifecycle with a fake voice provider;
5. integrate OpenAI Realtime WebRTC;
6. implement structured analysis and deterministic evidence application;
7. close retry, review, progress, and next-recommendation loop;
8. add Daily Mission scheduling, retention jobs, observability, and staging evaluation.

Do not expand the full catalog or polish every screen before both fake-provider and OpenAI-provider versions of the complete learning loop pass.
