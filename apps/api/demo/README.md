# API demos

These scripts create synthetic learners through Supabase Auth and exercise the public API through REST. Demo data is intentionally retained for manual inspection; automated tests with mandatory cleanup live in [`../integration/`](../integration/).

| File | Purpose | Data lifecycle |
| --- | --- | --- |
| [`run-persistent-scenario.sh`](run-persistent-scenario.sh) | Reuse `demo.scenario@emate.ai` and complete the representative housing learning journey. | Retained under one stable learner. |
| [`run-multi-learner.sh`](run-multi-learner.sh) | Create Alina, Bo, and Chen to demonstrate completion, abandonment, technical failure, idempotency, and read APIs. | Retained under timestamped learners. |
| [`verify-multi-learner.sql`](verify-multi-learner.sql) | Inspect rows created by the multi-learner demo in Supabase SQL Editor or `psql`. | Read-only verification. |
| [`.env.cloud.example`](../../../.env.cloud.example) | Root-level, sourceable Git Bash template for cloud endpoints and local-only secrets. | Copy to an ignored `.env.cloud`; never commit filled values. |

Run from the repository root in Git Bash. Both demo scripts refuse cloud writes unless `CONFIRM_CLOUD_WRITE=true`.

```bash
cp .env.cloud.example .env.cloud
# Replace every placeholder, then:
source .env.cloud

./apps/api/demo/run-persistent-scenario.sh
./apps/api/demo/run-multi-learner.sh
```

The scripts submit synthetic transcripts marked as speech. They verify REST orchestration and database writes, not microphone capture or WebRTC audio.
