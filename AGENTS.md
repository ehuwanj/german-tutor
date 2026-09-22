# AGENTS.md — Codex implementation guidance

This repository is for an AI-native German speaking tutor. Before changing behavior, read `docs/00-product-spec.md`, `docs/01-learning-architecture.md`, and `docs/03-learner-memory.md`.

Before writing any learning logic, prompt, or schema, also read:

- `docs/13-learning-rules.md` — every threshold, weight, and interval. No magic numbers in code; read the versioned config object.
- `docs/14-ai-prompt-and-output-contracts.md` — prompt registry, context caps, output schemas, validation and quarantine pipeline.
- `docs/15-cost-metering-and-monetization.md` — speaking-minute enforcement, which cannot be skipped because the client talks to the provider directly.
- `docs/16-compliance-and-data-protection.md` — EU region, retention, deletion, logging rules.
- `docs/17-operations-and-content-workflow.md` — notification scheduling, content seeding, evaluation gates, analytics schemas.

Which sections apply to your task:

| Task | Sections that apply |
| --- | --- |
| Code change (any function/behavior change) | Non-negotiable product rules, Architecture rules, Coding preferences, Test coverage on every function change, Test execution and reporting |
| Docs/content-only change | Non-negotiable product rules, Test execution and reporting |
| Environment/config change | Environment configuration, Test execution and reporting |
| Build or deployment (API image, Cloud Run, Android APK) | All of the code-change sections plus Required live integration gates before builds and deployment |

Do not apply the live integration gates to tasks that are not a build or deployment.

## Non-negotiable product rules

- Every Scenario must include actual learner speech. Do not create a text-only “complete scenario” path as the default.
- Every completed speaking Scenario must yield focused feedback and a retry/reuse step.
- Preserve conversation flow: minor errors are generally collected and corrected after the roleplay rather than interrupting every turn.
- Persist learning evidence, not unrelated personal facts. Phase 1 remembers the user as a learner.
- Daily engagement must be proactive but respectful: user-controlled time window, quiet hours, opt-out, no shame-based copy.
- Scenario content has a curated skeleton; the model may generate variations but must not invent the learning objective on the fly.
- Hidden mastery scores may be numeric. When mastery confidence is below the threshold defined in the versioned rules config, user-facing feedback shows qualitative bands (for example emerging/developing/solid) instead of numeric scores or percentages.

## Architecture rules

- Keep AI provider/model access behind adapters. Domain code must not call a vendor SDK directly.
- `Learning Orchestrator` owns session state, context assembly, structured AI calls, and transitions.
- `Learner Memory` is separate from raw messages/transcripts.
- `ScenarioDefinition` is separate from `ScenarioSession`.
- `ErrorOccurrence` is evidence; `ErrorPattern` is an aggregated hypothesis. Never treat one occurrence as a persistent weakness automatically.
- Store source/provenance for derived learner-state updates.
- Objective completion is detected deterministically from scenario checks. Never ask the roleplay model whether the learner succeeded.
- Meaningful spoken turns are defined by the versioned rules config (minimum duration, minimum token count, non-filler classification) and classified server-side. Never trust a client-reported turn count or duration for completion, metrics, or metering.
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

- Before building an API release image or launching/deploying the API on Google Cloud Run, run `npm run test:integration --workspace=@ai-tutor/api` from the repository root and require a passing result. A pass is a regression check on the currently deployed API, not validation of the unpublished local changes; it does not by itself authorize the deployment.
- Before building any mobile Android APK, including debug and release APKs, run `npm run test:integration --workspace=@ai-tutor/mobile` from the repository root and require a passing result. This applies to Expo, Android Studio/Gradle, EAS, and `android:release` build paths.
- Both commands automatically load the repository root `.env.cloud` and connect to the running cloud API and Supabase. Configure `API_BASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `CONFIRM_CLOUD_WRITE=true` in that file. Live integration configuration comes only from `.env.cloud`, not shell overrides or `.env.cloud.example`. Never print credentials or include `.env.cloud` in build artifacts.
- Mocked tests and ordinary `npm test` do not satisfy these gates. Missing configuration, skipped tests, an unavailable cloud service, failed assertions, or failed test-data cleanup must block the build/deployment until resolved. Do not silently bypass the gate.
- If the cloud dependency is unavailable, do not bypass the gate. Report the outage, pause the build, and resume once the service is restored. No local-mock fallback is permitted for this gate.
- Run the applicable gate during the current build/deployment task. Rerun it if relevant code or target configuration changes after it passes. Report the command and result with the build/deployment outcome.
- Because the pre-build API gate does not verify unpublished local server changes, deployment requires all three steps in order: the pre-build gate passes, the relevant local tests for those changes pass, and the API live integration suite is rerun after deployment to verify the new running version. A failing pre-build gate blocks the deployment; a passing one only clears the first step.

## Android release build runbook

- Run Android release commands from the repository root. First require a passing `npm run test:integration --workspace=@ai-tutor/mobile`, then run `npm run android:release --workspace=@ai-tutor/mobile`. Do not invoke Gradle directly for a release.
- The release script resolves the Android SDK from `ANDROID_HOME`, `ANDROID_SDK_ROOT`, or the standard Windows `%LOCALAPPDATA%\Android\Sdk` location. Do not commit `local.properties` or another developer's absolute SDK path.
- On Windows, keep the short-path build logic in `scripts/build-android-release.mjs`. It maps the checkout temporarily to a free drive letter and places native CMake output under that short root to avoid Ninja's 260-character filename limit. Do not replace this with a long checkout path or a repository-wide manual `subst` setup.
- Restore the ignored `.android-signing/` directory from the secure backup before building. It must contain `vmate-release.p12` and `credentials.json`. Never generate a replacement key for `com.vmate.tutor`: Android cannot update an installed app when release certificates differ. The established certificate SHA-256 digest is `2690ec766c27bdc3a6423db4463ae043bdbc45ca063e5fd5da1c677d65ed3e63`.
- Each successful release command increments both the semantic patch version and Android `versionCode`, writes `dist/android/vmate-<versionName>-<versionCode>.apk`, updates the `vmate-release.apk` alias and `release.json`, and leaves the version changes in `apps/mobile/app.json` and `apps/mobile/android/app/build.gradle`. Commit those two version changes with the release; do not reuse or decrease a published `versionCode`.
- A failed build restores the pre-build version files. Before distributing an APK, verify its signature, package/version metadata, ZIP integrity, clean installation, cold launch, foreground activity, and absence of fatal startup logs. Native microphone/WebRTC verification on a real device remains separate from the synthetic live integration gate.

## Environment configuration

- `.env.cloud` is the private local configuration file. Keep it ignored by Git. `.env.cloud.example` is the canonical version-controlled template: every assignment must have an empty value, including model names, URLs, flags, and non-secret defaults. Explain supported settings in comments.
- Before clearing a populated template value, copy it into `.env.cloud` only when that variable is missing; never overwrite an existing configured value. Remove duplicate assignments and remove unused variables only after checking runtime, build, test, and demo consumers. Verify retained values without printing secrets.
- Live integration suites must read only the repository root `.env.cloud`. Do not add shell overrides, fallback files, or automatic template loading. API runtime configuration remains separate: Cloud Run uses injected environment variables and Secret Manager, without packaging the local file.

## Test execution and reporting

- Run commands from the repository root using Node.js 24 and npm 11. For a full test request, run `npm test`, `npm run validate`, `npm run eval:fast`, and both live suites via `npm run test:integration`. If the API live suite fails and stops the combined command, run the mobile live suite separately so both results are available.
- Ordinary mobile tests include mocked screen workflows under `apps/mobile/test/screens/`; live mobile integration uses the real HTTP client against Cloud Run and Supabase. Do not replace live dependencies with mocks to make a failing integration pass.
- Check test summaries for skipped suites. Database, SQL/RLS, storage, optional provider, and device tests have additional prerequisites; run applicable suites when their dependencies are available and report unavailable or skipped coverage explicitly. Never use the cloud database as a substitute for an isolated local test database or run a reset against cloud data.
- Live tests create isolated learners and must clean them up even after failure. If cleanup fails, record the orphaned learner IDs in the test report and open a follow-up cleanup task; do not mark the gate as passed until cleanup succeeds. Preserve assertion failures and distinguish application defects, environment failures, and variable AI assessments. Do not weaken assertions or repeatedly rerun unchanged tests until they happen to pass.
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
