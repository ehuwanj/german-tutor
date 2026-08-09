# AI Tutor — Phase 1: German Speaking Coach

> Working project name. Brand name is intentionally undecided.

## Mission

Build an AI-native German learning app for Chinese-speaking adults, optimized for one outcome: **users speak German frequently, receive high-quality feedback, and become measurably better at real-world communication.**

The app is not a generic chatbot, not a Duolingo clone, and not yet a Personal AI Assistant. In Phase 1, it should **remember the user as a learner, not as a person**.

## Product principles

1. **Speaking first** — every Scenario requires the learner to speak; text-only completion is not the primary path.
2. **Feedback after speaking** — each meaningful speaking session produces focused, actionable feedback and at least one retry/reuse opportunity.
3. **Scenario over chat** — practice is organized around real communicative tasks, roles, constraints, and success criteria.
4. **Remember learning evidence** — errors, vocabulary production, hints, skill mastery, and learning preferences persist across sessions.
5. **Adaptive, not random** — the next Scenario and its prompts should deliberately reuse weak skills and recently learned language.
6. **Daily proactive learning** — the app greets the user and actively invites them into a short Daily Mission at an appropriate time.
7. **Conversation first, correction second** — avoid interrupting normal speech for every minor mistake; prioritize communication flow.
8. **Progress must be real** — show reduction in recurring errors, increased active vocabulary, speaking volume, and scenario competence; XP is secondary.
9. **Trust by design** — do not infer and retain unrelated private life facts merely because they appear in roleplay.
10. **Build a Learning Engine, not a generic Agent Platform** — Phase 1 abstractions serve learning quality first.

## Recommended first market

Chinese-speaking adults who live in Germany or plan to move to Germany, primarily learners moving from **B1 toward B2** who know some German but struggle to speak confidently in real situations. Adjacent levels may be supported later, but must not dilute the B1 → B2 wedge (see `docs/18-decision-backlog.md` §2).

## Core loop

```text
Daily invitation
    ↓
Recommended scenario
    ↓
Speak in roleplay
    ↓
Focused feedback
    ↓
Targeted retry
    ↓
Update learner memory
    ↓
Adaptive review
    ↓
Reuse in a later real scenario
```

## Repository structure

```text
ai-tutor/                              (working repo name; product name undecided)
├── README.md
├── AGENTS.md
├── docs/
│   ├── 00-product-spec.md             product definition, FRs, metrics
│   ├── 01-learning-architecture.md    pedagogy, learner model, evidence model
│   ├── 02-ai-tutor-behavior.md        tutor behavior policy
│   ├── 03-learner-memory.md           memory scope, write pipeline, provenance
│   ├── 04-scenario-system.md          Scenario schema, catalog, state machine
│   ├── 05-daily-engagement.md         proactive daily learning
│   ├── 06-data-model.md               entities, invariants, event taxonomy
│   ├── 07-platform-architecture.md    runtime topology, providers, security
│   ├── 08-evaluation-and-analytics.md evaluation layers, metrics
│   ├── 09-privacy-and-trust.md        privacy principles
│   ├── 10-mvp-roadmap.md              milestones 0–4
│   ├── 11-ux-flows.md                 screen-level interaction spec
│   ├── 12-service-contracts.md        domain service contracts
│   ├── 13-learning-rules.md           quantitative learning rules v1
│   ├── 14-ai-prompt-and-output-contracts.md  prompts, schemas, validation
│   ├── 15-cost-metering-and-monetization.md  unit cost, metering, tiers
│   ├── 16-compliance-and-data-protection.md  GDPR, retention, DSR
│   ├── 17-operations-and-content-workflow.md notifications, content, eval, i18n
│   ├── 18-decision-backlog.md         decision register (read before building)
│   ├── 19-implementation-plan.md      vertical-slice phases A–H (build order)
│   ├── 20-implementation-prompts.md   sequential, copy-ready implementation prompts
│   └── adr/
│       ├── 001-learning-first-platform.md
│       ├── 002-speaking-first.md
│       ├── 003-learning-only-memory.md
│       ├── 004-phase-1-technology-stack.md
│       ├── 005-api-runtime-and-deployment.md
│       ├── 006-data-jobs-auth-and-realtime-topology.md
│       └── 007-learning-rules-and-voice-metering.md
├── content/
│   ├── scenarios/                     versioned authored Scenario definitions
│   ├── skills/                        curated skill graph
│   ├── expressions/                   canonical target expressions
│   └── prompts/                       versioned prompt templates
├── packages/domain/src/types.ts
├── supabase/migrations/001_initial_schema.sql
├── scripts/                           doc-link and content validators
└── apps/mobile/src/README.md
```

## Confirmed Phase 1 implementation stack

- Mobile: React Native + Expo + TypeScript
- Backend/data: Supabase (Postgres, Auth, Storage, Realtime where useful) plus a TypeScript service layer
- API deployment: independent Node.js 24 LTS REST service on Google Cloud Run; Supabase Edge Functions are auxiliary only
- AI orchestration: backend-owned Learning Orchestrator with provider adapters
- Realtime voice: OpenAI Realtime API for the Phase 1 primary implementation, behind a provider abstraction that preserves migration to ElevenLabs
- Managed AI baseline: OpenAI API behind provider adapters
- Voice fallback and benchmark baseline: push-to-talk; faster-whisper for German STT and Piper for German TTS
- Push: Expo Notifications
- Jobs: Google Cloud Tasks for retryable per-item work and Cloud Scheduler for periodic sweeps (see ADR 006); Supabase `pg_cron`/`pgmq` are not the primary job system
- Data access: Kysely over a bounded Supabase pooler connection; Supabase migrations are the schema source of truth
- Analytics: event-based product + learning analytics

This is the implementation default for Phase 1. OpenAI Realtime is the initial voice provider, but vendor event formats and SDK types must remain inside adapters so ElevenLabs can be benchmarked or substituted without changing learning-domain code.

## Phase boundaries

### Phase 1 — German AI Tutor
Build learner modeling, speaking scenarios, feedback, adaptive review, daily proactive engagement, and learning progress.

### Future Phase 2 — AI learning companion for children
Potentially reuse skill state, mastery, adaptive planning, session orchestration, evaluation, and memory patterns. Do **not** add child-specific architecture now.

### Future Phase 3 — Personal AI Assistant
Potentially expand memory from learner-specific context to life context and add tools/actions. Do **not** store broad life facts or build generic agent infrastructure in Phase 1.

## Status

This repository contains the design baseline, the quantitative learning/AI/cost/compliance specifications needed to build against it, and domain/data scaffolding. No application code exists yet.

The next development task is the vertical slice defined in `docs/19-implementation-plan.md`: onboarding → one voice Scenario → feedback → learner memory update → next-day review recommendation.

Read before implementing: `docs/13-learning-rules.md` (all thresholds and formulas), `docs/14-ai-prompt-and-output-contracts.md` (prompt and structured-output contracts), `docs/15-cost-metering-and-monetization.md` (speaking-minute enforcement), and `docs/16-compliance-and-data-protection.md` (region, retention, and deletion obligations).
