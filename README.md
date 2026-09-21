# AI Tutor — Phase 1: German Speaking Coach

> Working project name. Brand name is intentionally undecided.

## Mission

Build an AI-native German learning app for Chinese-speaking adults, optimized for one outcome: **users speak German frequently, receive high-quality feedback, and become measurably better at real-world communication.**

The app is not a generic chatbot, not a Duolingo clone, and not yet a Personal AI Assistant. In Phase 1, it should **remember the user as a learner, not as a person**.

## Implementation status

This repository is an active vertical slice, not a finished mobile product. The cloud REST learning loop works against Cloud Run, Supabase, and the configured OpenAI analysis model. The native end-to-end voice journey does **not** currently have a passing live-device verification and should not be presented as working.

| Area | Current state | How it is verified |
| --- | --- | --- |
| REST scenario lifecycle | Working in staging | Dedicated cloud REST integration suite |
| Real post-session LLM analysis | Working in staging | Grounded feedback assertions against the configured OpenAI model |
| Database learning writes | Working through the REST flow | Feedback, review, progress, mission, and retained demo records |
| Mobile UI flow | Prototype | Deterministic fake client and component/state-machine tests |
| Supabase sign-in in mobile | Development-only | A pre-supplied access token; production sign-in is not wired |
| Baseline voice sample | Simulated in the mobile prototype | No real recording/upload path yet |
| Live OpenAI Realtime voice | Adapter and WebRTC transport exist, but end-to-end flow is unverified | No passing native-device cloud E2E test yet |
| Push notifications and production operations | Not release-ready | Further staging and compliance work required |

The REST demos and integration tests submit synthetic German transcripts marked as speech. They validate learning orchestration and persistence, but they do not prove microphone capture, audio quality, transcription, WebRTC stability, or spoken-turn trust. See [apps/api/README.md](apps/api/README.md) for the exact cloud test scope and [apps/mobile/README.md](apps/mobile/README.md) for mobile development details.

## Verify what works today

Install the pinned workspace dependencies with Node.js 24 and npm 11:

```bash
npm ci
npm test
npm run typecheck
```

Ordinary `npm test` runs deterministic workspace tests and does not contact cloud services. To exercise the deployed REST learning loop, copy [`.env.cloud.example`](.env.cloud.example) to the ignored `.env.cloud`, configure it as described in [apps/api/README.md](apps/api/README.md), then run the live suites:

```bash
# Creates isolated users, calls the real analysis LLM, and cleans up test data.
npm run test:integration

# Optional Git Bash demo: reuses demo.scenario@emate.ai and retains its learning data for inspection.
source .env.cloud
./apps/api/demo/run-persistent-scenario.sh
```

The live integration suites do not test realtime audio. A voice claim requires a native development build on a physical device, microphone permission, a real Supabase session, a successful WebRTC call, several real spoken turns, feedback, a spoken retry, and verification of the resulting server-side evidence. That acceptance run is still outstanding.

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

## System architecture

The application is a TypeScript monorepo with an Expo mobile client, a stateless Node.js API/BFF, deterministic learning-domain packages, Supabase persistence, and provider adapters. The backend owns authorization, session transitions, trusted model configuration, validation, learner-state writes, recommendations, review scheduling, and retention workflows.

```mermaid
flowchart TB
    Mobile["Expo mobile app<br/>Today · Scenario · Voice · Feedback · Review · Progress"]
    API["Node.js 24 API / BFF<br/>Fastify on Cloud Run"]
    Orchestrator["Learning Orchestrator<br/>session state · context · validation"]
    Domain["Deterministic domain rules<br/>mastery · patterns · review · missions"]
    Content["Versioned content<br/>scenarios · skills · prompts"]
    DB[("Supabase Postgres<br/>state · audit · idempotency")]
    Storage[("Supabase Storage<br/>short-lived private audio")]
    OpenAI["OpenAI adapters<br/>Realtime + structured analysis"]
    Tasks["Cloud Tasks"]
    Scheduler["Cloud Scheduler"]
    Push["Expo Push"]

    Mobile -->|"REST + Supabase JWT"| API
    API --> Orchestrator
    Orchestrator --> Domain
    Orchestrator --> Content
    Orchestrator --> DB
    API --> Storage
    API -->|"trusted SDP initialization"| OpenAI
    Mobile ==>|"direct WebRTC media"| OpenAI
    API --> Tasks
    Scheduler -->|OIDC| API
    Tasks -->|OIDC| API
    API --> Push
```

### Component boundaries

- **`apps/mobile`** — Expo/React Native UI, onboarding, Daily Mission, native WebRTC control, captions, reconnect/interruption state, feedback/retry, review, and progress.
- **`apps/api`** — versioned REST API, JWT verification, ownership checks, Scenario lifecycle, realtime initialization, adaptive endpoints, internal jobs, and health probes.
- **`packages/application`** — provider-neutral ports and orchestration services.
- **`packages/domain`** — pure session state machines and versioned learning rules; no vendor SDK calls.
- **`packages/contracts`** — Zod HTTP/AI schemas and generated OpenAPI.
- **`packages/data-supabase`** — Kysely repositories and transactional, idempotent, auditable learning commits.
- **`packages/providers-openai`** — OpenAI Realtime and structured-analysis transport details.
- **`content`** — immutable versioned Scenarios, skills, expressions, and prompt templates.

### LLM usage per exercise step

LLM work is split by step: live voice always goes to OpenAI Realtime, while post-session analysis and retry grading go through the configured analysis provider. In the staging `.env.cloud`, `AI_ANALYSIS_PROVIDER=openai-compatible` points that provider at DeepSeek (`https://api.deepseek.com`). Mid-session turn counting, utterance classification, hints, and review scheduling are deterministic rules and never call an LLM.

| Exercise step | LLM? | Provider / model |
| --- | --- | --- |
| Scenario start (`POST /scenario-sessions`) | No | — |
| Live roleplay dialogue (`/realtime-call`, `/utterances`) | Yes | OpenAI Realtime `gpt-realtime-2.1` (requires `OPENAI_API_KEY`) |
| Session end / analysis enqueue (`begin_analysis`) | No | — |
| Post-session feedback (`GET /feedback`) | Yes | Analysis provider; staging: DeepSeek `deepseek-v4-pro` via `POST /chat/completions` |
| Retry grading (`POST /retry-attempts`) | Yes | Analysis provider; staging: DeepSeek `deepseek-v4-flash` via `POST /chat/completions` |

Fallback paths: without `AI_ANALYSIS_PROVIDER` the API uses `FakePedagogyAnalysisProvider`, and without `OPENAI_API_KEY` the realtime path uses `FakeRealtimeVoiceProvider` — the full loop then runs deterministically offline. See `apps/api/src/main.ts` and `packages/providers-openai/src/compatible-analysis.ts`.

### Target voice and learning flow — not yet verified end to end

The diagram below is the intended production architecture, not a statement that the current mobile flow works. Cloud Run initializes realtime calls but does not proxy ongoing audio. The provider key, tutor instructions, model, voice, and output limits stay on the server.

```mermaid
sequenceDiagram
    participant M as Mobile
    participant A as Cloud Run API
    participant O as OpenAI
    participant Q as Cloud Tasks
    participant P as Postgres

    M->>A: Create and start ScenarioSession
    A->>P: Persist state, version, and targets
    M->>A: SDP offer
    A->>O: SDP plus trusted configuration
    O-->>A: SDP answer and opaque call handle
    A-->>M: SDP answer
    M->>O: Direct WebRTC learner audio and events
    O-->>M: Direct WebRTC tutor audio and events
    M->>A: Final normalized learner events
    A->>P: Messages, objective checks, speaking evidence
    A->>Q: Enqueue analysis with stable key
    Q->>A: Authenticated retryable task
    A->>O: Minimal-context structured analysis
    O-->>A: Structured candidate output
    A->>A: Schema, reference, grounding, confidence, privacy checks
    A->>P: Atomic feedback, memory, and review commit
    A-->>M: Feedback and targeted spoken retry
```

Realtime output never writes persistent learner state directly. Objective completion and meaningful spoken turns are classified server-side. Post-session AI output must pass the validation/quarantine pipeline before an auditable transaction updates mastery, error patterns, vocabulary state, feedback, and review items.

What is missing before this flow can be called operational:

- production mobile authentication instead of `EXPO_PUBLIC_API_TOKEN`;
- real baseline recording rather than the current simulated baseline action;
- a live-device test of microphone capture, SDP exchange, provider audio, captions, interruption, and reconnect behavior;
- proof that provider events are normalized and accepted as trusted server-side speaking evidence;
- a complete real-audio run through feedback and spoken retry, including failure recovery.

The mobile app uses `FakeLearningClient` unless `EXPO_PUBLIC_USE_HTTP_API=true`. In fake mode, learner turns and tutor replies are deterministic examples. HTTP mode exercises REST calls, but it does not by itself establish a realtime voice connection or make the flow production-ready.

## Deployment architecture

The target topology keeps application compute and primary data in EU regions: Supabase in Frankfurt and Google Cloud in `europe-west3` (or `europe-west4`). Cloud Run instances are stateless and connect through a bounded Supabase pooler.

```mermaid
flowchart LR
    App["Expo iOS / Android"]
    subgraph GCP["Google Cloud — Frankfurt"]
      Run["Cloud Run API<br/>non-root · min 1/max 5<br/>concurrency 40"]
      CT["Cloud Tasks"]
      CS["Cloud Scheduler"]
      SM["Secret Manager"]
      Obs["EU logs / metrics / traces"]
    end
    subgraph SB["Supabase — EU Frankfurt"]
      Auth["Auth + JWKS"]
      PG[("Postgres + RLS")]
      Obj[("Private Storage")]
    end
    AI["OpenAI API / Realtime"]
    Expo["Expo Push → APNs / FCM"]

    App -->|HTTPS| Run
    App -->|WebRTC| AI
    Run --> Auth
    Run --> PG
    Run --> Obj
    Run --> AI
    Run --> CT
    CT -->|OIDC| Run
    CS -->|OIDC sweeps| Run
    SM -->|runtime injection| Run
    Run --> Obs
    Run --> Expo
```

Cloud Scheduler runs bounded sweeps for analysis recovery, Daily Missions, notifications, audio deletion, transcript retention, skill snapshots/confidence decay, quarantine purge, and cost reconciliation. Per-item Cloud Tasks use stable names and database idempotency so duplicate or out-of-order delivery is safe.

Raw audio is private and deleted on the next calendar day by default. Audio, transcripts, quarantined output, and derived learning evidence have separate retention policies. Deletion audits retain outcomes and counts, never media content.

### Build, release, and rollback

1. CI installs from the lockfile and runs docs/content/prompt/OpenAPI validation, strict TypeScript, lint/format checks, tests, database/RLS suites, the fast evaluation gate, and the container build.
2. The multi-stage Docker build produces a Node 24 image whose runtime uses the unprivileged `node` user.
3. The image is pushed to Frankfurt Artifact Registry; Supabase migrations are applied with the least-privilege API, background, or deletion identity.
4. Deploy a zero-traffic revision from [`deploy/cloudrun.staging.yaml`](deploy/cloudrun.staging.yaml). Secrets are Secret Manager references, never values in source or images.
5. Verify `/health/live`, `/health/ready`, smoke/E2E, retention, migration compatibility, and evaluation gates before shifting traffic.
6. Roll back by routing traffic to the previous healthy Cloud Run revision. Database evolution follows expand/contract discipline and is tested against a restored staging backup.

Local development uses fake provider/task/push adapters, keeping the full learning loop deterministic without cloud access. Live release still requires provisioned EU infrastructure, least-privilege identities, native-device testing, funded provider access, and compliance approval. See [`docs/release-readiness-step12.md`](docs/release-readiness-step12.md).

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
└── apps/mobile/README.md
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

See the [database table guide](supabase/README.md#database-table-guide) for all 33 application tables, their purposes, foreign keys, logical relationships, and a diagram of the learning-data flow.
- Analytics: event-based product + learning analytics

This is the implementation default for Phase 1. OpenAI Realtime is the initial voice provider, but vendor event formats and SDK types must remain inside adapters so ElevenLabs can be benchmarked or substituted without changing learning-domain code.

## Phase boundaries

### Phase 1 — German AI Tutor
Build learner modeling, speaking scenarios, feedback, adaptive review, daily proactive engagement, and learning progress.

### Future Phase 2 — AI learning companion for children
Potentially reuse skill state, mastery, adaptive planning, session orchestration, evaluation, and memory patterns. Do **not** add child-specific architecture now.

### Future Phase 3 — Personal AI Assistant
Potentially expand memory from learner-specific context to life context and add tools/actions. Do **not** store broad life facts or build generic agent infrastructure in Phase 1.

## Current status

The backend vertical slice is deployed to staging and its public REST learning flow has passed the opt-in cloud integration suite with real Supabase persistence and real OpenAI analysis. A persistent `demo.scenario@emate.ai` journey is also available for manual database inspection. These tests use synthetic transcript requests and intentionally do not test WebRTC.

The Expo app remains a prototype. Its default path is deterministic, its baseline recording is simulated, and production authentication plus a verified live native voice journey remain incomplete. Provider-cost measurement, human pedagogical review, native-device reliability, and legal/compliance approval also remain release gates. The dated evidence in [`docs/release-readiness-step12.md`](docs/release-readiness-step12.md) should be refreshed before it is used as a release decision.

Read before implementing: `docs/13-learning-rules.md` (all thresholds and formulas), `docs/14-ai-prompt-and-output-contracts.md` (prompt and structured-output contracts), `docs/15-cost-metering-and-monetization.md` (speaking-minute enforcement), and `docs/16-compliance-and-data-protection.md` (region, retention, and deletion obligations).
