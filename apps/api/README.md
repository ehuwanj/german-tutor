# API application

`@ai-tutor/api` is the server-side composition root and HTTP boundary. It runs as a Fastify service locally and as a container on Google Cloud Run. It verifies Supabase JWTs, validates requests and responses with shared contracts, coordinates application use cases, and connects concrete database, AI-provider, task, and notification adapters.

## Responsibilities

- Expose health, onboarding, scenario, feedback, review, progress, entitlement, realtime-call, and internal-task endpoints.
- Authenticate learner requests and scope every operation to the verified user.
- Require idempotency keys for mutations and translate failures into stable API errors.
- Assemble the Learning Orchestrator and its adapters.
- Enqueue or execute post-session analysis and operational jobs.
- Load and validate runtime configuration before accepting traffic.

The API does not own learning formulas, wire-format definitions, SQL schema, or vendor-specific AI behavior. Those belong to `@ai-tutor/domain`, `@ai-tutor/contracts`, `supabase/`, and `@ai-tutor/providers-openai` respectively.

## Internal architecture

| Area | Main files |
| --- | --- |
| Process startup | `src/main.ts`, `src/config.ts` |
| HTTP composition and routes | `src/app.ts` |
| Supabase JWT verification | `src/auth.ts` |
| Persistent and development stores | `src/database-store.ts`, `src/fake-store.ts` |
| Adaptive learning integration | `src/adaptive-learning.ts` |
| Analysis lifecycle | `src/analysis-workflow.ts`, `src/job-runtime.ts` |
| Realtime roleplay prompt | `src/realtime-prompt.ts` |
| Cloud Tasks/Scheduler | `src/cloud-tasks.ts`, `src/cloud-scheduler.ts`, `src/internal-tasks.ts` |
| Notifications and deletion | `src/notifications.ts`, `src/account-deletion.ts` |

## Request workflow

```text
HTTP request
  -> Fastify route and rate limit
  -> Supabase bearer-token verification
  -> Zod contract validation
  -> idempotent command wrapper, for mutations
  -> application/domain operation
  -> Postgres and/or provider adapter
  -> response-contract validation
  -> JSON response
```

A speaking Scenario continues through explicit server-controlled states. Learner utterances are classified server-side; client-reported counts do not decide completion. After roleplay, analysis produces validated feedback, a spoken retry, evidence-backed learner-memory updates, and review items.

## REST API

The API route implementations are defined in this module. `src/app.ts` registers the health and learner routes, and `src/internal-tasks.ts` registers the optional Google Cloud Tasks route. The reusable Zod request/response schemas and generated OpenAPI document live in [`packages/contracts`](../../packages/contracts/); do not create a second set of transport schemas in this application.

### Conventions

- All `/v1/*` routes require `Authorization: Bearer <Supabase user access token>`.
- All learner mutation routes require an `Idempotency-Key` header containing at least eight characters. Repeating the same key and request returns the original result; reusing a key for a different request produces a conflict.
- JSON request bodies use `Content-Type: application/json`.
- IDs in path parameters are UUIDs.
- Errors use the normalized shape `{ "error": { "code", "message", "requestId" } }`.
- Health routes are intentionally unauthenticated. Internal task authentication is different from learner authentication and is described below.

Database access in the endpoint tables describes the production composition used when `DATABASE_URL` is configured. `R` means read, `I` insert, `U` update, and `U/I` upsert. Every mutating `/v1/*` request also reads and writes `command_idempotency`; this common access is shown as **Idempotency** instead of being repeated in every row. A dash means that the current implementation does not access PostgreSQL. This distinction is intentional: it makes endpoints that still return provisional or adapter-provided data visible instead of documenting planned persistence as if it already existed.

### Health and discovery

| Method | Path | Authentication | Success | Purpose | Database access |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/health/live` | None | `200` | Confirms that the HTTP process is running. | — |
| `GET` | `/health/ready` | None | `200` | Confirms that dependencies are ready; returns `503` when they are not. | R: `learner_profiles` (connectivity probe only) |
| `GET` | `/openapi.json` | None | `200` | Generated OpenAPI 3.0 document. Registered only outside production or when `EXPOSE_OPENAPI=true`. | — |

### Onboarding and planning

| Method | Path | Success | Purpose | Database access |
| --- | --- | --- | --- | --- |
| `POST` | `/v1/onboarding` | `201` | Persist explanation language, reported CEFR, goals, correction mode, session preference, timezone, and notification window. | U/I: `learner_profiles`; I: `learning_goals`; **Idempotency** |
| `POST` | `/v1/baseline-sessions` | `201` | Assess a baseline speaking sample from its server workflow input. | R: `learner_profiles`, `skill_definitions`; I: `assessments`; U/I: `skill_states`; **Idempotency** |
| `GET` | `/v1/daily-missions/today` | `200` | Select today's Daily Mission from current learner state. The current implementation does not persist the returned mission. | R: `learner_profiles`, `learning_goals`, `error_patterns`, `skill_definitions`, `review_items`, `learning_evidence`, `scenario_sessions`, `scenario_definitions` |
| `GET` | `/v1/scenarios/recommendations` | `200` | Return ranked Scenario recommendations after onboarding. A valid Auth user without a `learner_profiles` row currently receives an empty `items` array. Optional query parameters are `cursor` and `limit` (`1`–`50`). | R: `learner_profiles`, `learning_goals`, `error_patterns`, `skill_definitions`, `review_items`, `learning_evidence`, `scenario_sessions`, `scenario_definitions` |

Recommendation troubleshooting:

1. Authenticate through the same Supabase project trusted by the deployed API and send its user access token as `Authorization: Bearer <token>`.
2. Call `POST /v1/onboarding` for that user before requesting recommendations. The production query deliberately joins `scenario_definitions` to the caller's `learner_profiles` row so it can localize and rank results.
3. Confirm that the target database has active `scenario_definitions`. The current staging deployment returns 40 items for the onboarded `demo.scenario@emate.ai` learner.

An absent or invalid bearer token produces an authentication error; a successful `200` response with `"items":[]` normally means the authenticated user has no onboarding profile. If an onboarded user still receives no items, check `scenario_definitions.is_active` in the same Supabase database used by Cloud Run.

### Scenario sessions

| Method | Path | Success | Purpose | Database access |
| --- | --- | --- | --- | --- |
| `POST` | `/v1/scenario-sessions` | `201` | Create a session for a versioned Scenario and difficulty mode. | R: `scenario_definitions`; I: `scenario_sessions`; **Idempotency** |
| `GET` | `/v1/scenario-sessions/{sessionId}` | `200` | Read the current authoritative session state and meaningful spoken-turn count. | R: `scenario_sessions`, `scenario_definitions` |
| `POST` | `/v1/scenario-sessions/{sessionId}/commands/{command}` | `200` | Apply one explicit state-machine transition. `begin_analysis` also enqueues the analysis workflow described under the internal task endpoint. | R: `scenario_sessions`, `scenario_definitions`; U: `scenario_sessions`; **Idempotency** |
| `POST` | `/v1/scenario-sessions/{sessionId}/realtime-call` | `200` | Exchange a mobile WebRTC SDP offer for a provider SDP answer after session authorization. | R: `scenario_sessions`, `scenario_definitions`; **Idempotency**. The SDP exchange itself is handled by the realtime provider. |
| `POST` | `/v1/scenario-sessions/{sessionId}/utterances` | `201` | Store a finalized learner speech/text utterance and classify it server-side. | R: `scenario_sessions`, `scenario_definitions`; I: `conversations`, `messages`; U: `scenario_sessions`; **Idempotency** |
| `POST` | `/v1/scenario-sessions/{sessionId}/usage` | `202` | Accept an advisory usage heartbeat; it is not authoritative for metering. The current handler validates session ownership but does not persist the heartbeat. | R: `scenario_sessions`, `scenario_definitions`; **Idempotency**. It does not write `usage_ledger`. |
| `GET` | `/v1/scenario-sessions/{sessionId}/feedback` | `200` | Return focused post-session feedback, strength, outcome, and retry task. | R: `scenario_sessions`, `scenario_definitions`, `session_analyses`, `feedback_items` |
| `POST` | `/v1/scenario-sessions/{sessionId}/retry-attempts` | `201` | Assess the learner's spoken retry against the targeted feedback and commit evidence for its target. | R: `scenario_sessions`, `scenario_definitions`, `session_analyses`, `skill_definitions`, `vocabulary_items`, `learning_evidence`; I: `learning_evidence`, `learner_state_mutations`, and possibly `review_items`; U/I: `skill_states` and/or `vocabulary_states`; **Idempotency** |

Supported session commands are:

| Command | Meaning |
| --- | --- |
| `brief` | Move a created session into the briefing. |
| `start_roleplay` | Start the speaking roleplay. |
| `complete_roleplay` | Close a roleplay that satisfies deterministic completion requirements. |
| `close_scene_at_duration_limit` | Close the scene through the configured duration-limit path. |
| `begin_analysis` | Start or enqueue post-session analysis. |
| `publish_feedback` | Make validated focused feedback available. |
| `begin_retry` | Start the required targeted retry. |
| `complete` | Complete the session after pedagogical closure. |
| `abandon` | Record learner abandonment. |
| `fail_technical` | End the session because of an unrecoverable technical failure. |

Commands are not arbitrary actions: the domain state machine rejects transitions that are invalid for the current state.

### Feedback, review, progress, and entitlement

| Method | Path | Success | Purpose | Database access |
| --- | --- | --- | --- | --- |
| `POST` | `/v1/feedback/{feedbackItemId}/rating` | `204` | Record whether a feedback item was useful, not useful, or not an error. A `not_an_error` rating disputes linked evidence and recomputes derived learner state. | R/U: `feedback_items`; for `not_an_error`, also R/U: `error_occurrences`, `learning_evidence`, `error_patterns`, `skill_states`, `vocabulary_states`; I: `learner_state_mutations`; **Idempotency** |
| `GET` | `/v1/review-items/due` | `200` | Return the bounded queue of due review items. | R: `review_items`, `error_patterns`, `vocabulary_states`, `skill_definitions`, `learning_goals`, `scenario_definitions` |
| `POST` | `/v1/review-items/{reviewItemId}/attempts` | `204` | Record review outcome and hint level, then reschedule it. | R/U: `review_items`; **Idempotency** |
| `GET` | `/v1/progress/summary` | `200` | Return user-facing progress bands and trends rather than raw mastery scores. | R: `scenario_sessions`, `skill_states`, `skill_definitions`, `error_patterns`, `vocabulary_states`, `scenario_definitions` |
| `GET` | `/v1/entitlements` | `200` | Return the current speaking entitlement and usage window. The current implementation returns a provisional static entitlement. | — (does not yet read `entitlements` or `usage_ledger`) |

### Internal task endpoint

| Method | Path | Success | Purpose | Database access |
| --- | --- | --- | --- | --- |
| `POST` | `/internal/tasks/{taskName}` | `204` | Execute an authenticated, idempotent background task. Currently implemented task: `session-analysis`. | R: `scenario_sessions`, `scenario_definitions`, `conversations`, `messages`, `skill_definitions`, `vocabulary_items`, existing learning-state tables; I/U: `session_analyses`, `error_occurrences`, `learning_evidence`, `feedback_items`, `review_items`, `skill_states`, `error_patterns`, `vocabulary_states`, `learner_state_mutations`, `scenario_sessions`; invalid AI output is I: `ai_output_quarantine` |

This route is registered only when the complete Cloud Tasks configuration is present. It does **not** accept a Supabase token. It requires a Google OIDC bearer token issued for the configured audience and task service-account email, plus `X-Task-Idempotency-Key`. `X-CloudTasks-TaskRetryCount`, when present, is converted to the handler attempt number. Unknown tasks return `404` and a missing task idempotency key returns `400`.

### Source of truth and verification

- Route registration: `src/app.ts` and `src/internal-tasks.ts`
- Runtime schemas and OpenAPI registration: `packages/contracts/src/schemas.ts` and `packages/contracts/src/openapi.ts`
- Generated specification: `packages/contracts/openapi.json`
- Route/contract tests: `test/` and `packages/contracts/test/`

After changing an endpoint, update the shared contract, regenerate OpenAPI, and run `npm run validate:openapi` plus the API and contract test suites.

### Executable demo data

[`demo/run-multi-learner.sh`](demo/run-multi-learner.sh) is an end-to-end Git Bash REST client that creates three synthetic Supabase Auth users and deliberately leaves their API-generated data in PostgreSQL. It uses `curl` for HTTP and the repository's required Node.js runtime for safe JSON construction and extraction, so `jq` is not required.

| Learner | Profile | Journey |
| --- | --- | --- |
| Alina | B1, housing goal, balanced correction | Complete nine-turn speaking Scenario, analysis, feedback ratings, spoken retry, review attempt, progress, and entitlement reads. It also replays onboarding with the same idempotency key. |
| Bo | A2, work goal, light correction | Short baseline, one typed and one spoken turn, then learner abandonment. This demonstrates that text does not count as a spoken turn. |
| Chen | B2, work/confidence goals, intensive correction | Starts a hard Scenario and records a terminal technical failure. |

Prerequisites are a migrated and content-seeded Supabase instance, the API running with `DATABASE_URL`, and an anon key supplied without committing it. For the local stack:

```powershell
npm run db:start
npm run db:reset
npm run dev:api
```

In Git Bash, use the local anon key printed by `npx supabase status` or supplied through the environment:

```bash
export SUPABASE_ANON_KEY='<local anon key>'
bash ./apps/api/demo/run-multi-learner.sh
```

The default run ID contains the current UTC timestamp, so each invocation creates three fresh isolated accounts: `demo.alina.<run-id>@emate.ai`, `demo.bo.<run-id>@emate.ai`, and `demo.chen.<run-id>@emate.ai`. These are synthetic test users, not built-in application accounts. When `DEMO_PASSWORD` is empty, the script generates one cryptographically random password for the three accounts in that run and never prints it. Set `--demo-password` or `DEMO_PASSWORD` only when you intentionally need to sign in to the same synthetic accounts again.

The realtime endpoint is skipped by default. With the deterministic fake realtime adapter it can be included with `--include-realtime`; when a real provider is configured, also pass a genuine WebRTC offer through `--sdp-offer` or `SDP_OFFER`.

#### Running against Supabase Cloud and Cloud Run

Use the Supabase project URL and anon key from the Supabase project settings, and the deployed HTTPS Cloud Run service URL. Cloud execution creates persistent synthetic accounts and learning data, so the script refuses non-local URLs unless `--confirm-cloud-write` is present.

A sourceable template with the repository's cloud defaults is available at [`.env.cloud.example`](../../.env.cloud.example). Its defaults are:

| Variable | Cloud default/example |
| --- | --- |
| `API_BASE_URL` | `https://german-tutor-api-staging-<GCP_PROJECT_NUMBER>.europe-west3.run.app` |
| `SUPABASE_URL` | `https://<SUPABASE_PROJECT_REF>.supabase.co` |
| `SUPABASE_ANON_KEY` | Project-specific; no safe repository default |
| `SUPABASE_SERVICE_ROLE_KEY` | Project-specific `sb_secret_...` key (preferred) or legacy `service_role` JWT; only needed for confirmed user creation |
| `CONFIRM_CLOUD_WRITE` | `true` |
| `RUN_ID` | Empty; the script generates a UTC timestamp |
| `DEMO_PASSWORD` | Empty; a cryptographically random per-run password is generated |
| Realtime | Disabled unless `--include-realtime` is passed |
| OpenAPI check | Enabled unless `--skip-openapi` is passed |

Copy the template to an ignored local file, replace all placeholders, and source it in Git Bash. The template uses `export`, so variables are inherited by the demo script:

```bash
cp .env.cloud.example .env.cloud
# Edit .env.cloud without committing it.
source .env.cloud
bash ./apps/api/demo/run-multi-learner.sh
```

Retrieve the exact deployed Cloud Run URL rather than guessing it:

```bash
gcloud run services describe german-tutor-api-staging \
  --region europe-west3 \
  --format='value(status.url)'
```

The Supabase project URL and publishable key are available in the project's Connect/API settings. The service-role key has no non-secret default and must never be derived or placed in this repository.

If Supabase email confirmation is disabled for signups, the anon key is sufficient:

```bash
export API_BASE_URL='https://YOUR-CLOUD-RUN-SERVICE.run.app'
export SUPABASE_URL='https://YOUR-PROJECT-REF.supabase.co'
export SUPABASE_ANON_KEY='<Supabase publishable/anon key>'

bash ./apps/api/demo/run-multi-learner.sh \
  --confirm-cloud-write \
  --run-id "cloud-$(date -u +%Y%m%d%H%M%S)"
```

When email confirmation is enabled—as it normally should be in a cloud project—supply the service-role key only to this trusted local process. The script uses it solely against Supabase Auth's admin user-creation endpoint to create confirmed synthetic users; learner API calls still use each user's ordinary access token.

```bash
export API_BASE_URL='https://YOUR-CLOUD-RUN-SERVICE.run.app'
export SUPABASE_URL='https://YOUR-PROJECT-REF.supabase.co'
export SUPABASE_ANON_KEY='<Supabase publishable/anon key>'
export SUPABASE_SERVICE_ROLE_KEY='<Supabase secret/service-role key>'

bash ./apps/api/demo/run-multi-learner.sh \
  --confirm-cloud-write \
  --run-id "cloud-$(date -u +%Y%m%d%H%M%S)"

unset SUPABASE_SERVICE_ROLE_KEY
```

Never put either key in the script, shell history, source control, Cloud Run query parameters, or output files. Prefer exporting secrets from a temporary protected shell session and unset the service-role key immediately afterward. Cloud Run must allow the request to reach the application so its Supabase bearer token can be validated; if Cloud Run itself requires a Google IAM bearer token in the same `Authorization` header, place an authenticated gateway in front that preserves the application's authentication contract.

The deployed API must expose `/openapi.json` for the default full check (`EXPOSE_OPENAPI=true` in the Cloud Run service configuration). If intentionally disabled, add `--skip-openapi`; the rest of the demo still runs. Realtime remains opt-in and needs a valid WebRTC offer when the cloud API uses the real provider.

Afterward, run [`demo/verify-multi-learner.sql`](demo/verify-multi-learner.sql) in the cloud project's Supabase SQL Editor. Filter further by the printed run ID when multiple demo runs exist. The script intentionally does not delete the synthetic data, allowing inspection of all persisted relationships.

Run [`demo/verify-multi-learner.sql`](demo/verify-multi-learner.sql) in Supabase Studio or `psql` afterward to inspect profiles, goals, sessions, messages, analyses, feedback/disputes, learning evidence, review scheduling, audited learner-state mutations, and idempotency records. The queries only select synthetic demo addresses ending in `@emate.ai`. The Daily Mission response, advisory usage heartbeat, and current static entitlement are not expected to create rows, as documented above.

### Persistent common-scenario demo learner

[`demo/run-persistent-scenario.sh`](demo/run-persistent-scenario.sh) creates or reuses one stable learner, `demo.scenario@emate.ai` by default, and runs the representative `housing.viewing_apartment` scenario through onboarding, baseline, spoken turns, real analysis, focused feedback, rating, spoken retry, completion, review, progress, and Daily Mission REST APIs. The account and all generated rows are intentionally retained for manual inspection; rerunning the script adds another completed session to the same learner history.

Set a strong demo-only `DEMO_PASSWORD` and optionally override `DEMO_EMAIL` in the ignored `.env.cloud`, then run from Git Bash:

```bash
./apps/api/demo/run-persistent-scenario.sh
```

The script requires `CONFIRM_CLOUD_WRITE=true` and refuses a missing, placeholder, or short password. Keep the chosen password stable if the same demo account should be reused. It prints the user ID, scenario-session ID, feedback count, review count, progress count, and mission ID, but never prints the password or access token. Unlike automated integration data, this persistent demo data is not cleaned up automatically.

### Cloud REST integration test with the real analysis LLM

[`integration/cloud-rest.test.ts`](integration/cloud-rest.test.ts) is an opt-in integration suite for the deployed Cloud Run application and cloud Supabase database. It lives outside the normal `test` tree and uses `vitest.cloud.config.ts`, so ordinary `npm test` does not discover or import it. All learning behavior is exercised exclusively through the public application `/v1` REST API. Supabase Auth REST is used only to create and authenticate an isolated learner; the suite never queries Supabase Data REST, opens a database connection, or exercises WebRTC.

The suite uses a different isolated Supabase Auth user for each of three representative learning scenarios: housing, healthcare, and workplace. Each lifecycle supplies realistic German speech transcripts, completes roleplay, requests analysis, waits for feedback, rates feedback, performs a spoken retry, and completes the session. It also covers abandonment, technical failure, Daily Mission, due review, progress, and entitlement REST paths.

The test treats analysis as a black-box REST result: the strength must quote an exact learner turn from that scenario, feedback must satisfy the focused-feedback limits, and the retry must be scenario-specific rather than the repository's deterministic housing fake. The cross-domain fixtures make a housing-only fake output fail grounding outside housing. `OPENAI_API_KEY`, model selection, prompts, and trusted provider configuration remain server-side and must be configured on Cloud Run; they are never sent by this test client.

Run it from Git Bash with the ignored `.env.cloud` file already used by the demo:

```bash
./apps/api/integration/run-cloud-rest.sh
```

Both the launcher and npm command load the repository root `.env.cloud` automatically and use only its values. From any supported shell:

```bash
npm run test:integration --workspace=@ai-tutor/api
```

Required environment values are `API_BASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`. The admin key is used only by Supabase Auth REST to create and delete confirmed synthetic learners. Every created user ID is registered for cleanup immediately after Auth creation, and the suite's `afterAll` cleanup deletes every integration user even when a scenario assertion fails. Any cleanup failure fails the suite. Supabase's cascading deletion removes the associated integration data. Database persistence is verified before cleanup through subsequent application REST responses such as feedback, review, progress, and mission selection.

Normal API tests use `vitest.config.ts`, whose include pattern is limited to `test/**/*.test.ts`. Cloud tests use the separate `vitest.cloud.config.ts`, whose include pattern is limited to `integration/**/*.test.ts`. Consequently, ordinary `npm test` and CI do not even discover or import the cloud suite, regardless of environment variables. The dedicated suite requires `CONFIRM_CLOUD_WRITE=true` and valid cloud configuration; missing values fail the run instead of skipping tests.

The catalog assertion ensures the three fixture keys remain authored, but adding another catalog scenario does not automatically add an LLM test. Extend `scenarioCases` explicitly when another scenario needs live coverage. A full run makes one real session-analysis call and one real retry-assessment call per configured fixture and therefore creates temporary cloud data and consumes provider quota.

#### Managing the staging OpenAI secret

The staging service reads `OPENAI_API_KEY` from Google Secret Manager secret `staging-openai-api-key`. Never put its value in committed files, command arguments, Cloud Run environment-variable values, logs, or terminal output. Secret metadata and version state can be inspected without revealing the key:

```powershell
gcloud secrets describe staging-openai-api-key `
  --project german-tutor-staging

gcloud secrets versions list staging-openai-api-key `
  --project german-tutor-staging
```

To rotate the key, add a new immutable secret version from a protected file, note the version number printed by `gcloud`, and pin Cloud Run to that version. The file must contain only the key, with no surrounding quotes or trailing newline:

```powershell
gcloud secrets versions add staging-openai-api-key `
  --project german-tutor-staging `
  --data-file='C:\secure\openai-api-key.txt'

gcloud run services update german-tutor-api-staging `
  --region europe-west3 `
  --project german-tutor-staging `
  --set-secrets "DATABASE_URL=staging-database-url:latest,OPENAI_API_KEY=staging-openai-api-key:VERSION"
```

`--set-secrets` replaces the service's secret mapping, so the command must include both `DATABASE_URL` and `OPENAI_API_KEY`. Omitting `DATABASE_URL` creates a revision that cannot start. After the new revision is healthy and the REST integration suite passes, disable the superseded version:

```powershell
gcloud secrets versions disable OLD_VERSION `
  --secret staging-openai-api-key `
  --project german-tutor-staging
```

Re-enable a disabled version when rollback requires it:

```powershell
gcloud secrets versions enable VERSION `
  --secret staging-openai-api-key `
  --project german-tutor-staging
```

To stop using OpenAI, detach the key and its provider configuration from Cloud Run first. With no `OPENAI_API_KEY`, the current application composition falls back to its deterministic fake provider, so a real-LLM integration run must fail rather than be treated as passing:

```powershell
gcloud run services update german-tutor-api-staging `
  --region europe-west3 `
  --project german-tutor-staging `
  --remove-secrets OPENAI_API_KEY `
  --remove-env-vars OPENAI_ANALYSIS_MODEL,OPENAI_RETRY_MODEL,OPENAI_ANALYSIS_BASE_URL
```

Only after Cloud Run no longer references the secret should the whole secret be deleted:

```powershell
gcloud secrets delete staging-openai-api-key `
  --project german-tutor-staging
```

Deleting a secret is irreversible and removes all versions. Prefer disabling an individual version when temporary shutdown or rollback may be needed. Secret access should remain limited to the Cloud Run runtime service account:

```powershell
gcloud secrets add-iam-policy-binding staging-openai-api-key `
  --project german-tutor-staging `
  --member='serviceAccount:german-tutor-api-staging@german-tutor-staging.iam.gserviceaccount.com' `
  --role='roles/secretmanager.secretAccessor'
```

## Configuration

Important variables include `PORT`, `LOG_LEVEL`, `SUPABASE_JWKS_URL`, `SUPABASE_JWT_ISSUER`, `DATABASE_URL`, and `DATABASE_POOL_MAX`. OpenAI variables enable the live provider adapters; without an API key, development/test composition can use deterministic fakes. The `GOOGLE_CLOUD_*`, task service-account, and internal-handler variables must be configured as one complete group.

Never commit tokens, database passwords, or provider keys. Production secrets are injected from Google Secret Manager.

### Alternative analysis LLMs

Post-session analysis and retry assessment can use an OpenAI-compatible Chat
Completions provider such as DeepSeek or Qwen. This does not replace the realtime
voice provider; the two are configured independently.

```dotenv
AI_ANALYSIS_PROVIDER=openai-compatible
AI_ANALYSIS_API_KEY=...
AI_ANALYSIS_MODEL=<benchmark-approved pinned model id>
AI_RETRY_MODEL=<benchmark-approved pinned model id>
AI_ANALYSIS_BASE_URL=<provider base URL, including /v1 when required>
AI_ANALYSIS_RESPONSE_FORMAT=json_object
```

Use `json_object` for the broadest compatibility, or `json_schema` only when the
selected endpoint supports strict JSON Schema output. Application-level schema,
grounding, privacy, and quarantine validation still runs for every provider.
Before production, verify the provider's EU processing location, retention,
training opt-out, and DPA, then run the full golden evaluation suite for the exact
pinned model ID.

## Development

From the repository root:

```powershell
npm run dev:api
npm run test --workspace=@ai-tutor/api
npm run typecheck --workspace=@ai-tutor/api
```

The liveness endpoint is `/health/live`; readiness is `/health/ready`. OpenAPI is exposed at `/openapi.json` only outside production or when `EXPOSE_OPENAPI=true`.

The Dockerfile builds the workspace dependencies and produces the runtime image used by Cloud Run. Deployment details are in [`deploy/README.md`](../../deploy/README.md).

### Shared cloud environment

`.env.cloud` is the single local configuration file for API startup, Supabase access,
and API/mobile live integration tests. Copy `.env.cloud.example` and fill the
required values. `.env` and `.env.example` are no longer used. API startup loads
this file when present without overriding injected process variables. Cloud Run
continues to receive runtime values and secrets through its environment and
Secret Manager; `.env.cloud` stays excluded from Git and Docker build contexts.
Do not pass the whole file as a Cloud Run YAML env file: it is dotenv syntax and
also contains client/test-only values. Configure the server variables from it
using the existing deployment manifest and Secret Manager bindings.
