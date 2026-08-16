# Step 12 release-readiness report

**Recorded:** 2026-08-16  
**Scope:** first vertical slice, staging release gate

## Outcome

**Blocked for staging release.** The implementation and local verification gates pass, but this workspace has no authorized staging Supabase/Google Cloud project configuration and the configured OpenAI project previously returned insufficient-quota/geography errors. No claim of a live voice E2E, measured provider cost, backup restore, or deployed rollback is made.

## Definition of Done

| Item | Result | Evidence |
|---|---|---|
| Onboarding and baseline speech | PASS (local) | API/mobile lifecycle and baseline service tests |
| Scenario recommendation | PASS (local) | adaptive recommendation and multi-session tests |
| Multiple spoken roleplay turns | PASS (local fake provider) | server-classified lifecycle tests |
| Focused feedback and retry | PASS (local fake provider) | analysis closure and retry suites |
| Evidence-backed learner memory | PASS (database integration) | transactional learning-commit suite |
| Session-derived review item | PASS (database integration) | analysis commit/review scheduling tests |
| Progress reflects session | PASS (local/API) | adaptive progress implementation and mobile client tests |
| Next useful Daily Mission | PASS (local) | mission ranking and inactivity tests |

## Milestone gates

| Gate | Result |
|---|---|
| M0 voice latency tolerable | BLOCKED — requires a funded, region-compatible live provider run |
| M0 feedback useful in manual review | BLOCKED — German-proficient human review not recorded |
| M0 several spoken turns reliable | PASS with fake provider; BLOCKED live |
| M0 cost inputs and measured T/L | BLOCKED — no successful live metered session |
| M1 second/third session influenced by first | PASS — deterministic multi-session tests |
| M1 default next-day audio deletion | PASS implementation; BLOCKED staging storage proof |

## Deployment and security evidence

- Runtime container uses the unprivileged `node` user.
- Cloud Run manifest sets Frankfurt region, bounded concurrency/instances, startup/liveness probes, Secret Manager references, and a bounded database pool.
- API implements graceful SIGTERM/SIGINT shutdown and readiness checks.
- Tasks and Scheduler use separate OIDC service-account configuration and stable idempotency keys.
- Telemetry is serialized by field allowlist; transcript, audio, email, tokens, credentials, and arbitrary nested payloads are dropped.

## Evaluation

- Fast set: 20 B1/B2 cases.
- Blocking gates: schema validity 100%, privacy leakage 0, false-correction rate <=5%, category accuracy >=80%, correction recall >=60%, feedback discipline 100%.
- The fast fixture/harness verifies gate mechanics. It is not a substitute for running the actual pinned model over the labeled 100-turn and 20–30-session target dataset.

## Required external actions

1. Create/verify EU Supabase staging and apply migrations with the deletion/background roles.
2. Create Frankfurt Cloud Run, Tasks, Scheduler, Secret Manager, Artifact Registry, and least-privilege service accounts.
3. Supply a funded OpenAI project compatible with the selected EU processing endpoint and execute live voice/analysis benchmarks.
4. Run staging onboarding-to-next-mission E2E, load/reconnect/provider-failure, duplicate task, account deletion, backup/restore, and migration rollback suites.
5. Record current official provider rates and measured T/L, analysis tokens/session, `C_s`, and `C_s/L`; do not turn the soft minute target into a hostile-client enforcement claim.
6. Obtain German-proficient pedagogical review and complete legal/DPA checklist items.

## Rollback

Deploy revisions without traffic, run `/health/live`, `/health/ready`, smoke, migration compatibility, and fast evaluation, then shift traffic. On regression, route 100% traffic to the previous healthy Cloud Run revision. Database migrations must be expand/contract; test the documented down migration against a restored staging backup before traffic. Never roll application code back across an incompatible destructive migration.
