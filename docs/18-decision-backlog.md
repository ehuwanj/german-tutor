# Decision Backlog

These decisions should be resolved before or during implementation. None should block the current design baseline; recommended defaults are included.

## 0. Phase 1 implementation stack
Status: decided.
Decision: use React Native + Expo + TypeScript for mobile; Supabase/Postgres for database, authentication, storage, and applicable realtime capabilities; a TypeScript backend/service layer for the Learning Orchestrator; Expo Notifications for push; and Google Cloud Tasks plus Cloud Scheduler for asynchronous analysis and Daily Missions, as specified in §0.4. Use the OpenAI API as the initial managed AI baseline behind provider adapters. Use OpenAI Realtime as the Phase 1 primary realtime voice provider while preserving an adapter-isolated migration path to ElevenLabs. Preserve push-to-talk as the voice reliability fallback and benchmark faster-whisper and Piper as the open-source STT/TTS baseline.

## 0.1 API runtime and deployment
Status: decided.
Decision: implement the primary API/BFF as an independent Node.js 24 LTS TypeScript REST service deployed on Google Cloud Run. Use Supabase for managed Postgres, Auth, Storage, and applicable Realtime capabilities. Supabase Edge Functions are auxiliary only. Version public endpoints under `/v1`, keep Cloud Run instances stateless, and store durable session state and idempotency records in Postgres.

## 0.2 Dependency version policy
Status: decided.
Decision: when a dependency is first introduced, select the latest stable release compatible with the selected stable runtime/framework baseline. Do not use beta, canary, preview, release-candidate, or floating `latest` ranges in committed manifests. Commit the lockfile, use automated dependency update pull requests, and upgrade only after tests and provider contract checks pass. Major upgrades are explicit changes rather than automatic deployment events.

## 0.3 Data access and authorization
Status: decided.
Decision: use Kysely with a PostgreSQL driver through a bounded Supabase pooler connection. Supabase migrations remain the schema source of truth. The Node service verifies JWTs and performs application-level resource authorization. RLS protects direct authenticated Supabase access but is not claimed as protection against a privileged backend connection; backend defense relies on least privilege, ownership checks, constraints, audit, and adversarial tests. Multi-table learning-state changes execute in explicit TypeScript-owned transactions.

## 0.4 Asynchronous jobs
Status: decided.
Decision: use Google Cloud Tasks for retryable per-item asynchronous delivery to authenticated internal Cloud Run REST endpoints and Cloud Scheduler for bounded periodic sweep/enqueue jobs. Supabase `pg_cron`, `pgmq`, and Edge Functions are not the primary Phase 1 job system.

## 0.5 Realtime media topology
Status: decided.
Decision: the mobile app sends its SDP offer to the Node REST API, which initializes the call through OpenAI's unified `/v1/realtime/calls` endpoint with trusted configuration and returns the SDP answer. Media then flows directly between the app and OpenAI; Cloud Run does not proxy raw realtime audio by default, and the app receives no standard provider key or reusable client secret. Provider-specific transport remains behind adapters so ElevenLabs can replace OpenAI without changing domain logic.

## 0.6 Content and identifier convention
Status: decided.
Decision: authored content and public API contracts reference stable string keys (`scenarioKey`, `skillKey`, `expressionKey`). Database rows use UUID primary keys with a unique key column, and a seeder resolves keys to IDs at deploy time. Domain types reference content by key and user-scoped rows by ID. `content/**` is the authoring source of truth for Scenario and skill definitions; `scenario_definitions` and `skill_definitions` rows are generated from it and never hand-edited in production.

## 0.7 Learning rule constants
Status: decided.
Decision: all thresholds, weights, and intervals used by mastery updates, error-pattern promotion, vocabulary staging, review spacing, recommendation scoring, and meaningful-turn detection are specified in `docs/13-learning-rules.md` and versioned as `learningRulesVersion`. Changing a constant requires a version bump and is recorded on every affected mutation. Code must not embed unversioned magic numbers.

## 0.8 Voice metering
Status: decided.
Decision: because the mobile client sends media directly to the realtime provider (§0.5), Phase 1 does not claim hostile-client enforcement of speaking-minute ceilings. Initialize calls through the provider's unified server endpoint, enforce one active session and session-count entitlements, treat client-relayed timing as explicitly non-authoritative, and compare aggregate provider cost with internal estimates. Promote minute enforcement only after supported termination and usage contracts are proven. See `docs/15-cost-metering-and-monetization.md` §4.

## 1. Brand name
Status: temporary decision.
Decision: use **vmate** as the working product name; keep code/repo name `ai-tutor` until naming, trademark, domain, and app-store checks are completed.

## 2. Exact first learner band
Status: decided for launch.
Decision: optimize first for **B1 → B2**. Avoid A0-heavy curriculum in MVP; adjacent-level support must not dilute this wedge.

## 3. First scenario wedge
Status: decided at family level.
Decision: the launch catalog contains 40 high-priority Scenarios, exactly five in each of Daily Life, Housing, Healthcare, Government & Administration, Workplace, Career, Social Life, and Family & Children. Stable keys are authoritative in `docs/04-scenario-system.md` §8. Production activation still requires pedagogical and native-German review.

## 4. Voice interaction mode
Status: implementation validation required.
Decision: Realtime Voice is the target product experience; preserve push-to-talk as the reliability fallback and benchmark before launch.

## 5. Pronunciation scope
Status: decided for MVP.
Decision: ship preliminary pronunciation/comprehensibility feedback. Give specific sound, stress, or prosody guidance only when it can be localized reliably; otherwise avoid false precision.

## 6. Feedback score UI
Status: decided.
Decision: no exact 0–100 scores at launch. Surface a four-band descriptor plus trend, and only when estimate confidence is at least 0.4 with at least three independent evidence items. Band definitions and the suppression rule are in `docs/13-learning-rules.md` §3.6.

## 7. Daily reminder default
Status: decided.
Decision: notifications are opt-in during onboarding with a chosen window (morning / lunch / evening / custom / none) and default quiet hours 22:00–08:00 learner-local. Maximum one proactive notification per learner per local date. Cadence reduction after repeated ignores and the per-user scheduling algorithm are in `docs/17-operations-and-content-workflow.md` §2.

## 8. Subscription limits
Status: session-count baseline decided; minute limits and pricing remain provisional.
Decision: free tier grants 3 Scenario sessions per rolling 7 days, unlimited review, and 7 days of feedback history. Meaningful speaking minutes remain a measured soft target rather than a secure entitlement under direct WebRTC. Pro limits and price points are set only after Milestone 0 measures provider cost and confirms available enforcement controls. Billing uses native store purchases with server-side receipt validation.

## 9. Raw audio retention
Status: default decided; settings range remains to implement.
Decision: delete raw learner audio on the next calendar day by default and expose a user retention setting. Derived learning evidence does not require permanent raw audio; provider-side retention must be verified separately.

## 10. CEFR claims
Status: decided.
Decision: all user-facing and marketing copy uses “estimated” or “CEFR-aligned practice”. Never claim official certification, exam equivalence, or an assessed CEFR level. Copy rules are enforced by the review checklist in `docs/16-compliance-and-data-protection.md` §9.

## 11. Scenario content authoring workflow
Status: decided.
Decision: Scenario and skill definitions live as versioned JSON under `content/`, validated in CI against a schema plus referential checks, reviewed by a second person before merge, and seeded into Postgres by an idempotent seeder. A published definition is immutable; changes create a new `version`. Prompts live as versioned templates under `content/prompts/` and never inline in application code. Workflow detail in `docs/17-operations-and-content-workflow.md` §3.

## 12. Provider selection
Status: Phase 1 primary decided; later substitution remains benchmark-gated.
Decision: use OpenAI Realtime behind `RealtimeVoiceProvider` for the first vertical slice and Phase 1 baseline (the product term “ChatGPT” must not be used as the backend API identifier). Keep ElevenLabs as the first managed migration/challenger option. Vendor SDK types, realtime events, model identifiers, and transport details must not enter domain code or persisted learning events. Continue to benchmark faster-whisper for German STT and Piper for German TTS as the free/open-source baseline.
