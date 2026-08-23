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

## Configuration

Important variables include `PORT`, `LOG_LEVEL`, `SUPABASE_JWKS_URL`, `SUPABASE_JWT_ISSUER`, `DATABASE_URL`, and `DATABASE_POOL_MAX`. OpenAI variables enable the live provider adapters; without an API key, development/test composition can use deterministic fakes. The `GOOGLE_CLOUD_*`, task service-account, and internal-handler variables must be configured as one complete group.

Never commit tokens, database passwords, or provider keys. Production secrets are injected from Google Secret Manager.

## Development

From the repository root:

```powershell
npm run dev:api
npm run test --workspace=@ai-tutor/api
npm run typecheck --workspace=@ai-tutor/api
```

The liveness endpoint is `/health/live`; readiness is `/health/ready`. OpenAPI is exposed at `/openapi.json` only outside production or when `EXPOSE_OPENAPI=true`.

The Dockerfile builds the workspace dependencies and produces the runtime image used by Cloud Run. Deployment details are in [`deploy/README.md`](../../deploy/README.md).
