# ADR 007: Versioned learning rules, deterministic objective detection, and voice metering

## Status

Accepted — 2026-08-09

## Context

The design baseline — product spec through service contracts, plus the decision backlog and implementation plan — settled product scope, pedagogy, architecture, and deployment topology. A pre-implementation review found three classes of gap that blocked coding rather than merely leaving detail open.

1. **Quantitative rules were absent.** Mastery updates, error-pattern promotion, vocabulary staging, review spacing, and recommendation ranking were specified only qualitatively ("strong positive", "thresholds should be tuned"). "Meaningful spoken turn" — the gate for Scenario completion, the north-star metric, and entitlement metering — was never defined at all. Without values, Phases B, F, and G of the implementation plan cannot be written or tested.

2. **Objective completion had no mechanism.** Scenario objectives were prose strings. `completeRoleplay` was specified to check "objective state" with no stated source of truth, which in practice would mean asking the roleplay model whether the learner succeeded — the same model that was instructed to stay in character and not grade.

3. **Voice minutes are not a secure D1 entitlement.** ADR 006 routes realtime media directly between the mobile client and provider, so Cloud Run does not observe it. Client-secret expiry is not session termination, and an OpenAI client secret may create multiple sessions while valid. Phase 1 therefore uses session-count admission and treats client-relayed speaking time as a sourced learning/cost estimate.

## Decision

### Versioned learning rules

All learning constants live in `docs/13-learning-rules.md` and are exposed to code as one frozen configuration object in `packages/domain`, tagged `learningRulesVersion` (currently 1). Every persisted evidence, occurrence, pattern, feedback, review, mission, and state row records the version that produced it. Changing a constant is a version bump; historical rows retain their original version.

Mastery uses a bounded multiplicative update — `m' = m ± α·|e|·(1−m or m)` with `α` widening as estimate confidence falls — rather than an opaque model. Mastery is recomputable from the evidence chain, which is what makes dispute reversal and audit possible. Confidence decays with inactivity; mastery does not.

Error categories become a closed enum. Free-text categories cannot be aggregated into a `normalizedKey`, which would silently break the product's core "remembers what you get wrong" promise.

### Meaningful spoken turn

Defined by an exhaustive ordered four-class scheme (`noise` / `substantive` / `meaningful` / `minimal`) over voice-activity duration and content-token count, excluding tutor-audio overlap and filler-only tokens, with a 90-second per-utterance cap. The pure classifier runs server-side, while each input records whether its source was client-relayed, provider-attested, or server-observed. Only `meaningful` and `substantive` count toward a Scenario's turn minimum. Text input never counts.

### Deterministic objective detection

Scenario objectives become structured objects carrying completion `checks` with lexical or semantic matchers. Lexical checks are evaluated deterministically against finalized transcript turns during roleplay. Semantic checks are resolved by post-session analysis, which may satisfy a pending check but may never un-satisfy a deterministically satisfied one, nor add or rename checks. A Scenario cannot be reported complete with a required check unsatisfied.

### Prompt and output contracts

Prompts are immutable versioned files under `content/prompts/`, never string literals. Structured outputs validate against Zod schemas that also generate the provider schema and the OpenAPI component. A seven-stage validation pipeline (parse, referential, grounding, confidence floor, privacy scrub, policy, commit) stands between any model output and learner state, with rejected items persisted to a quarantine table for evaluation rather than discarded or shown.

### Voice metering

Voice control uses supported layers:

- session-count admission and a database-enforced single active session per user;
- backend-mediated SDP initialization through the provider's unified call endpoint, keeping trusted configuration and the standard provider key server-side;
- an application target duration and response-token cap for normal clients, without claiming hostile-client termination;
- advisory heartbeats and finalized utterance metadata with explicit source trust;
- append-only learning/cost estimates;
- aggregate reconciliation only at granularity supported by the provider usage API.

Speaking-minute limits remain provisional until supported termination and trusted usage contracts are proven.

### Compliance baseline

The served market is Germany, so EU data protection applies from the first external tester. Region selection (EU Supabase and Cloud Run), the records of processing, per-purpose legal bases, retention matrix, data-subject-request workflows, and the Art. 9 assessments for roleplay health content and voice data are specified in `docs/16-compliance-and-data-protection.md`. Items requiring counsel are marked, not guessed.

## Consequences

- Phases B, F, and G become implementable and testable; twelve named invariants replace informal intent.
- Scenario authoring gets harder: every objective now needs checks, and every check needs matchers that admit reasonable paraphrase. That cost is deliberate — it is what removes the model from the grading path. A second-person pedagogical review is now mandatory before merge.
- Existing authored Scenarios were migrated to structured objectives and raised to the decided B1 → B2 launch band; the content validator enforces both.
- The schema grew: audio lifecycle, AI execution audit, quarantine, learner-state mutation audit, command idempotency, entitlements, usage ledger, reconciliation, push tokens, notification sends, and deletion audit. User-owned tables carry RLS for direct authenticated access; privileged backend access is governed separately. Append-only tables are trigger-protected.
- Free-tier economics remain unresolved by design. The cost model is symbolic and its rate table is explicitly empty; Milestone 0 must fill it before pricing or before confirming that the free tier stays on realtime voice rather than push-to-talk.
- Tuning is now a measurable activity rather than a guess: the constants have an owner document, and the evaluation harness has gates that block regressions.

## Alternatives considered

- **Leave constants to implementation discretion.** Rejected: the values encode pedagogy decisions, and burying them in code makes them unreviewable and untunable.
- **Let the roleplay model report objective success.** Rejected: it conflicts with staying in character, cannot be tested deterministically, and makes completion non-reproducible.
- **Proxy realtime audio through Cloud Run to meter it (D2).** Rejected for Phase 1 because of latency, bandwidth cost, and reconnect complexity. The consequence is explicit: D1 cannot claim secure speaking-minute enforcement without a supported provider-side termination and usage contract.
- **Decrement a minutes counter per session.** Rejected: unauditable and guaranteed to drift under at-least-once delivery.
