# API cloud integration tests

This directory contains the live black-box REST suite for the deployed API and its Git Bash launcher. Ordinary `npm test` excludes it.

| File | Purpose |
| --- | --- |
| [`cloud-rest.test.ts`](cloud-rest.test.ts) | Vitest scenarios against Cloud Run, Supabase Auth, and the configured real analysis LLM. |
| [`run-cloud-rest.sh`](run-cloud-rest.sh) | Optional Git Bash launcher for the same live suite. |

From the repository root:

```bash
cp .env.cloud.example .env.cloud
# Replace every placeholder, then:
npm run test:integration --workspace=@ai-tutor/api
```

Each scenario uses an isolated `@emate.ai` learner. Cleanup is mandatory and deletes every created Auth user and its cascading application data, including after test failures. The suite calls public `/v1` REST endpoints for learning behavior and does not test WebRTC.

The suite automatically loads the repository root `.env.cloud`; no `source` or
`RUN_CLOUD_REST_INTEGRATION` flag is needed. Only `.env.cloud` supplies live-test configuration; shell variables do not override it.
Set `API_BASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`,
`SUPABASE_SERVICE_ROLE_KEY`, and `CONFIRM_CLOUD_WRITE=true`. Missing configuration
fails clearly, without silently skipping tests. The file is required; `.env.cloud.example` is never loaded by tests. The existing
`test:integration:cloud` workspace command runs the same suite.
