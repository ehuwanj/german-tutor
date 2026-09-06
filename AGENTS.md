# AGENTS.md — Codex implementation guidance

This repository is for an AI-native German speaking tutor. Before changing behavior, read `docs/00-product-spec.md`, `docs/01-learning-architecture.md`, and `docs/03-learner-memory.md`.

Before writing any learning logic, prompt, or schema, also read:

- `docs/13-learning-rules.md` — every threshold, weight, and interval. No magic numbers in code; read the versioned config object.
- `docs/14-ai-prompt-and-output-contracts.md` — prompt registry, context caps, output schemas, validation and quarantine pipeline.
- `docs/15-cost-metering-and-monetization.md` — speaking-minute enforcement, which cannot be skipped because the client talks to the provider directly.
- `docs/16-compliance-and-data-protection.md` — EU region, retention, deletion, logging rules.
- `docs/17-operations-and-content-workflow.md` — notification scheduling, content seeding, evaluation gates, analytics schemas.

## Non-negotiable product rules

- Every Scenario must include actual learner speech. Do not create a text-only “complete scenario” path as the default.
- Every completed speaking Scenario must yield focused feedback and a retry/reuse step.
- Preserve conversation flow: minor errors are generally collected and corrected after the roleplay rather than interrupting every turn.
- Persist learning evidence, not unrelated personal facts. Phase 1 remembers the user as a learner.
- Daily engagement must be proactive but respectful: user-controlled time window, quiet hours, opt-out, no shame-based copy.
- Scenario content has a curated skeleton; the model may generate variations but must not invent the learning objective on the fly.
- Hidden mastery scores may be numeric; user-facing feedback should avoid fake precision when evidence is weak.

## Architecture rules

- Keep AI provider/model access behind adapters. Domain code must not call a vendor SDK directly.
- `Learning Orchestrator` owns session state, context assembly, structured AI calls, and transitions.
- `Learner Memory` is separate from raw messages/transcripts.
- `ScenarioDefinition` is separate from `ScenarioSession`.
- `ErrorOccurrence` is evidence; `ErrorPattern` is an aggregated hypothesis. Never treat one occurrence as a persistent weakness automatically.
- Store source/provenance for derived learner-state updates.
- Objective completion is detected deterministically from scenario checks. Never ask the roleplay model whether the learner succeeded.
- Meaningful spoken turns are classified server-side. Never trust a client-reported turn count or duration for completion, metrics, or metering.
- Learning constants come from the versioned rules config. A literal threshold in application code is a defect.
- Prefer Postgres first. Do not introduce graph databases, Kafka, or a general agent framework without demonstrated need.
- Any write affecting mastery or persistent memory should be idempotent and auditable.

## Coding preferences

- TypeScript strict mode.
- Domain types and pure learning logic should live outside UI code.
- Prefer explicit state machines/enums for learning sessions over unconstrained agent loops.
- Add tests for learning rules and state transitions before UI polish.
- Use structured outputs with validation for AI-generated assessments.
- Log prompt/model version for evaluation reproducibility, but never log secrets.
- Every function change requires reviewing test coverage. See "Test coverage on every function change".

## Test coverage on every function change

This is mandatory and applies to every change that adds, removes, or modifies a function, method, or its signature/behavior — including refactors that preserve intent.

- For each changed function, explicitly determine whether unit tests and integration tests need to be added or adapted to cover the new or changed behavior. Do not assume existing tests still cover it.
- New functions must have unit tests covering their behavior, edge cases, and error paths. New or changed behavior that crosses process/service boundaries (API, DB/Supabase, AI provider, mobile HTTP client) must also be covered by the relevant integration suite.
- Changed signatures, return shapes, or side effects require updating every affected test — including callers' tests — so assertions reflect the new contract. Deleted functions require removing or repointing their now-dead tests.
- When a change touches learning rules, state transitions, mastery/memory writes, or metering/completion classification, the corresponding tests are required, not optional. A behavior change without a matching test change is a defect.
- If you deliberately decide a change needs no test update, state which function changed and why existing coverage is sufficient. Silence is not an acceptable answer.
- Report, per changed function, which tests were added or adapted (or why none were needed) alongside the change. Run the applicable suites (`npm test` and, when boundaries are crossed, the live suites via `npm run test:integration`) and report results. Never weaken assertions or delete tests merely to make a change pass.

## Required live integration gates before builds and deployment

- Before building an API release image or launching/deploying the API on Google Cloud Run, run `npm run test:integration --workspace=@ai-tutor/api` from the repository root and require a passing result.
- Before building any mobile Android APK, including debug and release APKs, run `npm run test:integration --workspace=@ai-tutor/mobile` from the repository root and require a passing result. This applies to Expo, Android Studio/Gradle, EAS, and `android:release` build paths.
- Both commands automatically load the repository root `.env.cloud` and connect to the running cloud API and Supabase. Configure `API_BASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `CONFIRM_CLOUD_WRITE=true` in that file. Live integration configuration comes only from `.env.cloud`, not shell overrides or `.env.cloud.example`. Never print credentials or include `.env.cloud` in build artifacts.
- Mocked tests and ordinary `npm test` do not satisfy these gates. Missing configuration, skipped tests, an unavailable cloud service, failed assertions, or failed test-data cleanup must block the build/deployment until resolved. Do not silently bypass the gate.
- Run the applicable gate during the current build/deployment task. Rerun it if relevant code or target configuration changes after it passes. Report the command and result with the build/deployment outcome.
- The pre-build API gate exercises the currently deployed API; it does not verify unpublished local server changes. Also run the relevant local tests for those changes, and rerun the API live integration suite after deployment to verify the new running version.

## Environment configuration

- `.env.cloud` is the private local configuration file. Keep it ignored by Git. `.env.cloud.example` is the canonical version-controlled template: every assignment must have an empty value, including model names, URLs, flags, and non-secret defaults. Explain supported settings in comments.
- Before clearing a populated template value, copy it into `.env.cloud` only when that variable is missing; never overwrite an existing configured value. Remove duplicate assignments and remove unused variables only after checking runtime, build, test, and demo consumers. Verify retained values without printing secrets.
- Live integration suites must read only the repository root `.env.cloud`. Do not add shell overrides, fallback files, or automatic template loading. API runtime configuration remains separate: Cloud Run uses injected environment variables and Secret Manager, without packaging the local file.

## Test execution and reporting

- Run commands from the repository root using Node.js 24 and npm 11. For a full test request, run `npm test`, `npm run validate`, `npm run eval:fast`, and both live suites via `npm run test:integration`. If the API live suite fails and stops the combined command, run the mobile live suite separately so both results are available.
- Ordinary mobile tests include mocked screen workflows under `apps/mobile/test/screens/`; live mobile integration uses the real HTTP client against Cloud Run and Supabase. Do not replace live dependencies with mocks to make a failing integration pass.
- Check test summaries for skipped suites. Database, SQL/RLS, storage, optional provider, and device tests have additional prerequisites; run applicable suites when their dependencies are available and report unavailable or skipped coverage explicitly. Never use the cloud database as a substitute for an isolated local test database or run a reset against cloud data.
- Live tests create isolated learners and must clean them up even after failure. Preserve assertion failures and distinguish application defects, environment failures, and variable AI assessments. Do not weaken assertions or repeatedly rerun unchanged tests until they happen to pass.
- Synthetic speech fixtures verify REST workflows, not microphone capture or WebRTC. Report native device verification separately. A test-only request does not authorize deploying the API or building an APK.
- Report commands, passed/failed/skipped counts, and material blockers. Preserve unrelated workspace changes; avoid broad formatting changes just to make validation green.

## Definition of done for the first vertical slice

1. User completes onboarding and baseline speaking sample.
2. App recommends one Scenario.
3. User completes voice roleplay with multiple spoken turns.
4. Session generates top feedback items and one targeted retry.
5. Learner memory receives evidence-backed updates.
6. Review queue includes at least one item derived from the session.
7. Progress view reflects the session.
8. Daily Mission can recommend the next useful activity.
