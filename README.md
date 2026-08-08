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

Chinese-speaking adults who live in Germany or plan to move to Germany, especially learners around **A2–B2** who know some German but struggle to speak confidently in real situations.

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
ai-tutor/
├── README.md
├── AGENTS.md
├── docs/
│   ├── 00-product-spec.md
│   ├── 01-learning-architecture.md
│   ├── 02-ai-tutor-behavior.md
│   ├── 03-learner-memory.md
│   ├── 04-scenario-system.md
│   ├── 05-daily-engagement.md
│   ├── 06-data-model.md
│   ├── 07-platform-architecture.md
│   ├── 08-evaluation-and-analytics.md
│   ├── 09-privacy-and-trust.md
│   ├── 10-mvp-roadmap.md
│   ├── 11-decision-backlog.md
│   ├── 12-ux-flows.md
│   ├── 13-service-contracts.md
│   └── adr/
├── content/
│   ├── scenarios/
│   └── skills/
├── packages/domain/src/types.ts
├── supabase/migrations/001_initial_schema.sql
└── apps/mobile/src/README.md
```

## Suggested implementation stack

- Mobile: React Native + Expo + TypeScript
- Backend/data: Supabase (Postgres, Auth, Storage, Realtime where useful)
- AI orchestration: backend-owned Learning Orchestrator with provider adapters
- Voice: streaming-capable STT/TTS/realtime provider abstraction
- Push: Expo Notifications initially
- Jobs: Postgres-backed queue / scheduled jobs for Daily Missions and asynchronous analysis
- Analytics: event-based product + learning analytics

The concrete model and voice vendor should remain replaceable behind interfaces.

## Phase boundaries

### Phase 1 — German AI Tutor
Build learner modeling, speaking scenarios, feedback, adaptive review, daily proactive engagement, and learning progress.

### Future Phase 2 — AI learning companion for children
Potentially reuse skill state, mastery, adaptive planning, session orchestration, evaluation, and memory patterns. Do **not** add child-specific architecture now.

### Future Phase 3 — Personal AI Assistant
Potentially expand memory from learner-specific context to life context and add tools/actions. Do **not** store broad life facts or build generic agent infrastructure in Phase 1.

## Status

This repository currently contains the design baseline and implementation-ready domain/data scaffolding. The next development task should implement a vertical slice: onboarding → one voice Scenario → feedback → learner memory update → next-day review recommendation.
