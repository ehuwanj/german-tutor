# API cloud integration tests

This directory contains the opt-in black-box REST suite for the deployed API and its Git Bash launcher.

| File | Purpose |
| --- | --- |
| [`cloud-rest.test.ts`](cloud-rest.test.ts) | Vitest scenarios against Cloud Run, Supabase Auth, and the configured real analysis LLM. |
| [`run-cloud-rest.sh`](run-cloud-rest.sh) | Load `.env.cloud`, enable the explicit cloud-test guard, and run the dedicated Vitest configuration. |

From the repository root:

```bash
cp .env.cloud.example .env.cloud
# Replace every placeholder, then:
./apps/api/integration/run-cloud-rest.sh
```

Each scenario uses an isolated `@emate.ai` learner. Cleanup is mandatory and deletes every created Auth user and its cascading application data, including after test failures. The suite calls public `/v1` REST endpoints for learning behavior and does not test WebRTC.
