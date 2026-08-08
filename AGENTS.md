# AGENTS.md — Codex implementation guidance

This repository is for an AI-native German speaking tutor. Before changing behavior, read `docs/00-product-spec.md`, `docs/01-learning-architecture.md`, and `docs/03-learner-memory.md`.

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
- Prefer Postgres first. Do not introduce graph databases, Kafka, or a general agent framework without demonstrated need.
- Any write affecting mastery or persistent memory should be idempotent and auditable.

## Coding preferences

- TypeScript strict mode.
- Domain types and pure learning logic should live outside UI code.
- Prefer explicit state machines/enums for learning sessions over unconstrained agent loops.
- Add tests for learning rules and state transitions before UI polish.
- Use structured outputs with validation for AI-generated assessments.
- Log prompt/model version for evaluation reproducibility, but never log secrets.

## Definition of done for the first vertical slice

1. User completes onboarding and baseline speaking sample.
2. App recommends one Scenario.
3. User completes voice roleplay with multiple spoken turns.
4. Session generates top feedback items and one targeted retry.
5. Learner memory receives evidence-backed updates.
6. Review queue includes at least one item derived from the session.
7. Progress view reflects the session.
8. Daily Mission can recommend the next useful activity.
