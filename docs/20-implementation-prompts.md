# Sequential Implementation Prompts

## 1. How to use this runbook

Run the prompts in order. Give one prompt to the coding agent per task. Do not combine steps: each step has a verification gate that becomes the next step's prerequisite.

Before every step, the agent must:

1. read `AGENTS.md` and the documents named in that prompt;
2. inspect the current working tree and preserve unrelated/user changes;
3. use the newest stable dependency versions compatible with Node.js 24 LTS and the selected stable Expo SDK compatibility set;
4. avoid prerelease/canary packages and commit the lockfile when dependencies change;
5. keep vendor SDKs outside domain/application packages;
6. add tests before or with behavior;
7. run the prompt's verification commands and report any remaining gap;
8. stop after the stated deliverable—do not begin the next prompt automatically.

If a prerequisite is missing, finish only the missing prerequisite that belongs to the current step. If fulfilling it would materially enter another step, stop and report the dependency.

## Step 0 — Freeze and verify the design baseline

```text
Prepare the german-tutor repository for implementation without building product behavior yet.

Read completely:
- AGENTS.md
- README.md
- docs/18-decision-backlog.md
- docs/19-implementation-plan.md
- docs/20-implementation-prompts.md
- docs/adr/004-phase-1-technology-stack.md through ADR 007

Tasks:
1. Inspect staged, unstaged, and untracked changes. Preserve all existing design work.
2. Run the existing document, content, TypeScript, and diff-format checks.
3. Confirm that all internal document references resolve and that no stale references remain to client-secret issuance, provider-side session ceilings, highestHintNeeded, or direct authenticated feedback updates.
4. Add a concise implementation-readiness checklist to the handoff response; do not create application code.
5. Do not stage, commit, or discard changes unless explicitly requested.

Verify:
- npm run validate
- git diff HEAD --check

Done when the current design baseline passes, or when every blocker is listed with exact file/line evidence. Stop after reporting readiness.
```

## Step 1 — Scaffold the workspace, API, mobile app, and CI

```text
Implement Step 1 of docs/20-implementation-prompts.md: the executable workspace foundation.

Prerequisite: Step 0 passed.

Read completely:
- AGENTS.md
- docs/07-platform-architecture.md
- docs/19-implementation-plan.md Phase A and §7
- docs/16-compliance-and-data-protection.md logging/secrets sections

Use these decisions:
- Node.js 24 LTS, strict TypeScript, ESM
- npm workspaces unless the existing repository already chose another manager
- Fastify for apps/api
- latest stable Expo SDK compatibility set and Expo Router for apps/mobile
- Vitest for tests

Tasks:
1. Create apps/api with health/live and health/ready routes, graceful shutdown, environment validation, and a production Dockerfile suitable for Cloud Run.
2. Replace the mobile placeholder with an Expo development-build application and minimal Expo Router shell. Do not implement product screens yet.
3. Create package boundaries for domain, contracts, application, data-supabase, providers-openai, and observability. Empty packages must have a documented purpose and valid exports.
4. Configure strict shared TypeScript settings and workspace scripts for build, typecheck, test, lint/format check, content validation, and docs validation.
5. Add CI using immutable installs. Ensure secrets are not required for unit tests.
6. Add .env.cloud.example entries with descriptions but no real values.

Tests/verification:
- clean workspace install from the committed lockfile
- npm run validate
- npm run test
- npm run build (or explicit API/mobile-equivalent build checks documented in the handoff)
- build the API Docker image

Done when a fresh checkout can install, validate, test, build the API container, and launch the mobile development shell. Stop before adding domain behavior.
```

## Step 2 — Implement deterministic domain rules and session state machine

```text
Implement Step 2: pure learning-domain behavior with no database, HTTP, UI, or provider calls.

Prerequisite: Step 1 passed.

Read completely:
- docs/01-learning-architecture.md
- docs/03-learner-memory.md
- docs/04-scenario-system.md
- docs/13-learning-rules.md
- docs/adr/002-speaking-first.md
- docs/adr/003-learning-only-memory.md
- docs/adr/007-learning-rules-and-voice-metering.md

Tasks:
1. Move/refine domain types into packages/domain without introducing vendor dependencies.
2. Export one frozen learningRulesV1 configuration containing every numeric constant from docs/13.
3. Implement the exhaustive utterance classifier, including sourceTrust propagation.
4. Implement ScenarioSession transitions as pure functions with explicit commands and domain errors.
5. Implement mastery/confidence updates, vocabulary transitions, ErrorPattern lifecycle/priority, review scheduling, recommendation scoring, Daily Mission selection, and feedback ranking.
6. Implement deterministic objective matcher evaluation. Treat authored regex as trusted curated content but test pathological/invalid patterns.
7. Make time an explicit function input; no hidden Date.now calls.

Tests:
- every invariant in docs/13 §11
- boundary/property tests for all clamps, thresholds, intervals, and mutually exclusive utterance classes
- one ErrorOccurrence cannot activate a pattern
- text cannot complete a speaking Scenario
- disputed evidence replay reverses only the derived contribution
- duplicate input does not produce duplicate domain output when the same evidence ID is applied

Verify:
- npm run test --workspace=@ai-tutor/domain (adapt to actual workspace name)
- npm run validate

Done when all learning rules are deterministic, pure, versioned, and fully tested. Stop before contracts or persistence.
```

## Step 3 — Create runtime contracts, OpenAPI, prompts, and fake providers

```text
Implement Step 3: application boundary contracts and provider-neutral test doubles.

Prerequisite: Step 2 passed.

Read completely:
- docs/02-ai-tutor-behavior.md
- docs/12-service-contracts.md
- docs/14-ai-prompt-and-output-contracts.md
- docs/07-platform-architecture.md provider/context sections

Tasks:
1. In packages/contracts, define Zod schemas for REST requests/responses, normalized utterance/events, AI outputs, errors, pagination, idempotency, and Realtime SDP initialization.
2. Generate OpenAPI components/routes from those same schemas; do not maintain a second handwritten schema.
3. Create content/prompts with immutable versioned prompt files and metadata required by docs/14.
4. Implement prompt registry validation: placeholders, schema name, version, prohibited secret patterns, and required metadata.
5. In packages/application, define ports for repositories, transactions, clock, IDs, tasks, storage, analysis, and Realtime voice.
6. Implement deterministic fake Realtime and analysis providers with fixtures for success, partial objective completion, invalid AI output, interruption, reconnect, and provider failure.
7. Add provider contract tests that future OpenAI and ElevenLabs adapters must pass.

Verify:
- generated OpenAPI is deterministic and checked for drift
- prompt validation runs in npm run validate
- fake-provider contract tests pass
- npm run validate && npm run test

Done when the full application can be developed against provider-neutral contracts without OpenAI credentials. Stop before database implementation.
```

## Step 4 — Make the Supabase migration executable and test authorization

```text
Implement Step 4: a reproducible local/staging Supabase data boundary.

Prerequisite: Step 3 passed.

Read completely:
- docs/06-data-model.md
- docs/16-compliance-and-data-protection.md
- docs/adr/006-data-jobs-auth-and-realtime-topology.md
- supabase/migrations/001_initial_schema.sql

Tasks:
1. Execute the migration against a clean local Supabase/Postgres instance; fix SQL/runtime issues rather than only parsing the file.
2. Add migration tests for foreign keys, checks, unique/partial indexes, immutable/append-only triggers, deletion behavior, and idempotency constraints.
3. Add direct-client RLS tests for authenticated owner, non-owner, and anonymous access.
4. Confirm authenticated users cannot update feedback content or ratings directly; feedback ratings must go through the Node API.
5. Define/document the least-privilege privileged backend and background-task access model. Do not claim that client RLS constrains a bypass role.
6. Add private Storage bucket/migration configuration and signed-URL tests where local tooling supports it.
7. Ensure child user_id values cannot disagree with their parent session/conversation ownership; add composite constraints or remove unsafe redundant ownership columns.

Verify:
- reset/apply all migrations from empty state
- run SQL/integration authorization tests
- npm run validate && npm run test

Done when schema creation is repeatable and cross-user/direct-client access tests pass. Stop before implementing Kysely repositories.
```

## Step 5 — Implement Kysely repositories and transactional learning commit

```text
Implement Step 5: persistence adapters and audited application transactions.

Prerequisite: Step 4 passed.

Read completely:
- docs/03-learner-memory.md
- docs/06-data-model.md
- docs/13-learning-rules.md dispute/replay sections
- docs/adr/006-data-jobs-auth-and-realtime-topology.md

Tasks:
1. Configure Kysely with the selected PostgreSQL driver and a bounded connection pool suitable for Cloud Run/Supabase.
2. Generate or maintain database types from the migration without making Kysely a second migration authority.
3. Implement repository ports for profiles, scenarios, sessions, messages, evidence, errors, vocabulary, skills, feedback, review, missions, usage estimates, and audit.
4. Require userId/ownership context on every user-owned repository method; make unsafe unscoped reads difficult or impossible.
5. Implement one transaction that applies a validated SessionAnalysis, writes evidence/occurrences, updates learner state, creates review items, records mutations, and marks the analysis applied.
6. Implement command and analysis idempotency under concurrent duplicate requests.
7. Implement disputed-feedback replay from evidence and prove it is auditable.

Tests:
- rollback at every transaction stage
- concurrent duplicate analysis/command delivery
- ownership predicate omission/adversarial cases
- pool exhaustion/recovery at a small configured pool size
- recomputation from evidence equals stored learner state

Verify:
- integration tests against local Postgres
- npm run validate && npm run test

Done when persistence is transactionally correct and replay-safe. Stop before public REST routes.
```

## Step 6 — Implement the REST API with fake providers

```text
Implement Step 6: the complete REST lifecycle using fake providers only.

Prerequisite: Step 5 passed.

Read completely:
- docs/11-ux-flows.md
- docs/12-service-contracts.md
- docs/19-implementation-plan.md Phase D
- docs/16-compliance-and-data-protection.md logging/security sections

Tasks:
1. Implement Supabase JWT verification through JWKS, stable authenticated user context, and object ownership checks.
2. Implement the /v1 endpoints listed in docs/19 Phase D except live OpenAI behavior; Realtime initialization uses a fake adapter.
3. Validate every request and response with packages/contracts.
4. Require Idempotency-Key on retriable mutations and return the recorded response for exact safe replay.
5. Add stable error codes, cursor pagination, request IDs, redacted structured logging, rate limits, and graceful shutdown.
6. Wire application services to Kysely repositories and fake providers.
7. Generate and expose OpenAPI for development/staging without exposing secrets.

Tests:
- Fastify injection contract tests for every endpoint
- missing/expired/foreign JWT and object-level authorization attacks
- lost-response retry and concurrent duplicate mutation
- full fake-provider lifecycle from onboarding through next recommendation

Verify:
- npm run validate && npm run test
- API build/container smoke test

Done when the entire learning loop is executable through REST with fake voice/analysis providers. Stop before live OpenAI integration.
```

## Step 7 — Build the minimal mobile vertical slice against fake providers

```text
Implement Step 7: functional mobile UX for the complete fake-provider loop.

Prerequisite: Step 6 passed.

Read completely:
- docs/11-ux-flows.md
- apps/mobile/src/README.md if it still exists
- docs/00-product-spec.md core loop and feedback sections
- docs/05-daily-engagement.md

Tasks:
1. Implement authentication/onboarding, Today, Scenario briefing, voice-session shell, feedback, spoken retry, due review, and progress summary.
2. Use TanStack Query for server state and an explicit reducer/state machine for transient voice/session UI.
3. Make microphone/listening/AI-speaking/reconnecting/error states unmistakable.
4. Preserve the distinction between typed and spoken evidence.
5. Implement hint ladder, pause/exit, resume, captions, feedback rating, and accessible controls.
6. Connect to the fake-provider API mode so tests are deterministic and require no microphone/provider account.
7. Add Maestro coverage for the fake end-to-end learning loop.

Verify:
- mobile typecheck/tests
- build a development client for the available platform
- Maestro fake-provider happy path and interruption/retry error paths
- npm run validate && npm run test

Done when a tester can complete the entire product loop deterministically without OpenAI. Stop before live media.
```

## Step 8 — Integrate OpenAI Realtime through unified WebRTC initialization

```text
Implement Step 8: live OpenAI Realtime while preserving provider neutrality.

Prerequisite: Step 7 passed.

Before coding, fetch and read the current official OpenAI Realtime WebRTC, unified /v1/realtime/calls, session configuration, data-event, interruption, and data-retention documentation. Use only currently supported fields; do not infer single-use secrets, hard duration ceilings, or per-session usage APIs.

Also read completely:
- docs/07-platform-architecture.md voice sections
- docs/14-ai-prompt-and-output-contracts.md realtime prompt
- docs/15-cost-metering-and-monetization.md §4
- docs/16-compliance-and-data-protection.md
- docs/adr/006 and ADR 007

Tasks:
1. Implement the OpenAI server adapter that accepts an authenticated SDP offer, combines it with trusted configuration, calls /v1/realtime/calls, and returns the SDP answer.
2. Keep the standard provider key, trusted instructions, tool configuration, and safety identifier server-side.
3. Implement mobile WebRTC media/data-channel handling in an Expo development build.
4. Normalize final learner/tutor events; persist sourceTrust=client_relayed unless a trusted provider/server channel proves otherwise.
5. Implement barge-in, response cancellation, target-duration UI shutdown, reconnect/restart, and fallback to push-to-talk.
6. Cap tutor verbosity/output tokens using supported fields.
7. Run the provider contract suite against OpenAI and record the exact model/SDK/API versions.

Tests:
- real German B1/B2 turns including hesitation, numbers, names, and interruption
- modified/repeated SDP initialization and parallel active-session attempts
- network loss/recovery and fallback
- verify no provider key or reusable secret reaches the mobile bundle/logs

Done when one real multi-turn Scenario works reliably and all provider-neutral contract tests pass. Stop before persistent AI assessment.
```

## Step 9 — Implement structured analysis, feedback, retry, and memory commit

```text
Implement Step 9: the pedagogical closure after a completed live/fake roleplay.

Prerequisite: Step 8 passed.

Read completely:
- docs/14-ai-prompt-and-output-contracts.md
- docs/13-learning-rules.md feedback/evidence sections
- docs/03-learner-memory.md
- docs/08-evaluation-and-analytics.md

Tasks:
1. Implement the OpenAI structured-analysis adapter separately from Realtime.
2. Assemble only minimal relevant learner context; never send the full learner history by default.
3. Implement parse, referential validation, grounding, confidence, privacy, policy, and quarantine stages.
4. Enqueue analysis through an application task port; use a local in-process test adapter now and preserve Cloud Tasks semantics/idempotency.
5. Commit validated evidence through the Step 5 transaction.
6. Return one strength, top one to three improvements, natural alternatives, and a targeted spoken retry.
7. Implement retry assessment and Helpful/Not helpful/Not an error behavior, including evidence replay for disputes.

Tests:
- invalid JSON/schema, invented skill/expression, ungrounded quote, privacy leak, low confidence, duplicate task delivery
- one occurrence remains candidate
- spoken retry produces distinct evidence but not an extra roleplay turn
- no partial learner-state mutation on failure

Verify:
- golden analysis fixtures
- npm run validate && npm run test
- complete fake and live Scenario → feedback → retry flows

Done when every completed speaking Scenario closes the feedback/retry/memory loop safely. Stop before adaptive review UI expansion.
```

## Step 10 — Close review, recommendation, progress, and baseline adaptation

```text
Implement Step 10: prove that one session changes what the learner receives next.

Prerequisite: Step 9 passed.

Read completely:
- docs/13-learning-rules.md review/recommendation/mission sections
- docs/01-learning-architecture.md
- docs/11-ux-flows.md Review and Progress sections

Tasks:
1. Implement baseline speaking assessment as revisable weak-confidence evidence; it may create occurrences/candidates but not active ErrorPatterns from one sample.
2. Implement due-review query, attempt recording, deterministic rescheduling, retirement, and later reactivation.
3. Implement recommendation ranking and fixed-template “Why this?” explanations.
4. Implement progress aggregation with confidence display gates and no fake precision.
5. Update mobile Review and Progress flows to production behavior.
6. Add a multi-session simulation proving review and recommendations change after evidence, hints, success, failure, and disputes.

Verify:
- deterministic clock-based review tests
- second/third session influenced by first-session evidence
- inactive learner sees friendly restart without backlog shame
- npm run validate && npm run test

Done when the vertical slice meets Definition of Done items 1–7 except production scheduling/operations. Stop before notifications/jobs.
```

## Step 11 — Add Cloud Tasks, Scheduler, notifications, and retention

```text
Implement Step 11: production asynchronous operations.

Prerequisite: Step 10 passed.

Read completely:
- docs/05-daily-engagement.md
- docs/16-compliance-and-data-protection.md retention/deletion sections
- docs/17-operations-and-content-workflow.md
- docs/adr/006-data-jobs-auth-and-realtime-topology.md

Tasks:
1. Implement Google Cloud Tasks adapter calling authenticated internal Cloud Run endpoints with stable task names/idempotency keys.
2. Implement Cloud Scheduler sweep/enqueue jobs for analysis recovery, Daily Missions, notifications, audio deletion, transcript retention, snapshots/decay, quarantine purge, and aggregate cost reconciliation.
3. Implement Expo push token lifecycle, one-proactive-notification-per-local-date guard, quiet hours, cadence reduction, and deep links.
4. Implement idempotent audio deletion across Storage and documented derivatives, with deletion audit but no retained content.
5. Add local fake task/scheduler/push adapters so integration tests do not require Google Cloud.
6. Add retries, poison-task handling, operational status, and runbooks.

Verify:
- duplicate/out-of-order task delivery
- timezone/DST and notification preference changes
- deletion retry and account deletion
- no notification spam and no shame copy
- npm run validate && npm run test

Done when Daily Mission, notification, analysis, and deletion jobs are production-shaped and idempotent. Stop before deployment hardening.
```

## Step 12 — Deploy staging, add observability/evaluation, and pass the vertical slice

```text
Implement Step 12: staging deployment and release-quality verification of the first vertical slice.

Prerequisite: Step 11 passed.

Read completely:
- docs/08-evaluation-and-analytics.md
- docs/10-mvp-roadmap.md Milestones 0–1
- docs/15-cost-metering-and-monetization.md
- docs/16-compliance-and-data-protection.md launch checklist
- docs/17-operations-and-content-workflow.md evaluation/runbooks
- AGENTS.md Definition of Done

Tasks:
1. Add Cloud Run deployment configuration with non-root image, secret injection, probes, graceful shutdown, bounded pool/concurrency, min/max instances, and rollback procedure.
2. Configure staging Supabase and Google Cloud Tasks/Scheduler with least-privilege identities.
3. Add structured logs, traces, metrics, alerts, and cost attribution without transcript/audio/PII leakage.
4. Implement the German B1/B2 voice benchmark and pedagogical golden-set evaluation gates.
5. Run load, reconnect, provider failure, duplicate task, privacy deletion, backup/restore, and migration rollback tests.
6. Measure actual provider cost and T/L ratio; update the dated rate table. Do not finalize minute entitlements unless supported enforcement controls have been proven.
7. Execute the full onboarding → baseline → recommendation → live Scenario → feedback → retry → memory → review → progress → next mission flow in staging.
8. Produce a release-readiness report with pass/fail evidence for every AGENTS.md Definition of Done item and every Milestone 0/1 exit criterion.

Verify:
- npm run validate && npm run test
- CI green from clean checkout
- staging smoke/E2E/evaluation suites green
- git diff --check

Done when the first vertical slice is demonstrably complete in staging, or the report identifies exact blockers with evidence. Do not start catalog expansion or private-beta work automatically.
```

## 2. Execution checkpoint format

After each prompt, record:

```text
Step:
Outcome: complete | blocked
Changed files:
Key decisions made:
Tests run and results:
Known limitations:
Prerequisite status for next step:
```

Do not mark a step complete merely because scaffolding exists. Its stated verification gate must pass.
