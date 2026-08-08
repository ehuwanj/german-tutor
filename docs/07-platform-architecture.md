# Platform Architecture v1

## 1. Architecture goal

Build the smallest robust platform that can deliver high-quality adaptive speaking sessions. Avoid a generic multi-agent platform in Phase 1.

## 2. Logical architecture

```text
┌──────────────────────── Mobile App ────────────────────────┐
│ Today · Practice · Voice Session · Review · Progress       │
└───────────────────────────┬─────────────────────────────────┘
                            │ HTTPS / streaming audio
                            ▼
┌──────────────────────── API / BFF ─────────────────────────┐
│ Auth · user settings · session APIs · progress · privacy   │
└───────────────────────────┬─────────────────────────────────┘
                            ▼
┌──────────────────── Learning Orchestrator ─────────────────┐
│ Session state machine                                      │
│ Context Builder                                            │
│ Scenario personalization                                  │
│ AI provider/model routing                                  │
│ Structured-output validation                               │
│ Feedback + evidence pipeline                               │
└───────────────┬────────────────┬────────────────────────────┘
                │                │
                ▼                ▼
        Learner Model        Content Engine
        / Memory             / Scenario catalog
                │                │
                └────────┬───────┘
                         ▼
               Postgres / Supabase
                         │
                ┌────────┴─────────┐
                ▼                  ▼
          Object Storage       Job Queue/Scheduler
          audio optional       analysis, daily missions

External provider adapters:
- LLM / structured reasoning
- STT / realtime speech
- TTS / voice
- Push notifications
- Analytics/observability
```

## 3. Mobile

Recommended: React Native + Expo + TypeScript.

Reasons:
- iOS/Android from one codebase;
- audio/notifications ecosystem;
- rapid iteration for a small team;
- OTA/update options where policy permits.

Core mobile modules:
- auth/onboarding;
- Today/Daily Mission;
- Scenario catalog;
- voice session controller;
- transcript/caption UI;
- feedback/retry;
- review;
- progress;
- settings/privacy/notifications.

## 4. Backend

Recommended initial platform: Supabase/Postgres plus a TypeScript backend/service layer.

Backend responsibilities:
- authorization and row ownership;
- Scenario retrieval/versioning;
- learner-state retrieval;
- session creation/state transitions;
- AI request orchestration;
- persistence of validated analysis;
- review scheduling;
- Daily Mission generation;
- push scheduling;
- analytics events.

Do not put sensitive orchestration/model keys in the mobile client.

## 5. Learning Orchestrator

This is the core application service, not a free-running agent.

Responsibilities:

1. create ScenarioSession;
2. build minimal learner context;
3. enforce session state machine;
4. call speech/LLM adapters;
5. validate structured outputs;
6. emit learning evidence;
7. run mastery/error/vocabulary updates;
8. generate retry and review items;
9. log execution/version metadata.

## 6. Voice architecture

Support two implementation modes behind one interface.

### Mode A — Push-to-talk turn based

```text
record learner audio
→ upload/stream STT
→ transcript
→ roleplay response generation
→ TTS
→ playback
```

Pros: easier to control, debug, and evaluate. Recommended MVP fallback.

### Mode B — Realtime speech-to-speech

Use when provider quality/latency is sufficient. Still capture turn boundaries and transcript/evidence for the learning pipeline.

The application domain should consume normalized `LearnerUtterance` and `TutorUtterance`, not vendor-specific event types.

### Initial provider strategy

- Product requirement: Realtime Voice is the target experience; push-to-talk remains the reliability fallback.
- Initial managed AI baseline: use the OpenAI API—not the consumer ChatGPT product—behind the provider interfaces for conversation/realtime experiments and structured post-session analysis.
- Provider portability: model identifiers and vendor event formats stay inside adapters so an alternative such as Qwen or another self-hosted model can be benchmarked and substituted without changing learning-domain code.
- Free/open-source speech prototype baseline: benchmark `faster-whisper` with a multilingual Whisper model for German STT and Piper German voices for TTS. These have no per-request API fee but require local/server compute and do not by themselves provide a polished full-duplex speech-to-speech service.
- Candidate challenger: benchmark current Qwen audio/ASR/TTS models only when their German support, license, hardware footprint, streaming latency, and deployment path meet the same test protocol.
- Do not choose one permanent “best” speech provider from marketing claims. Gate selection on a German B1/B2 test set covering accents, hesitations, phone-like audio, numbers, names, administrative vocabulary, latency, interruption handling, cost, and data retention.

Realtime conversation and pedagogical assessment may use different providers/models. Realtime output must not directly write persistent mastery: post-session structured analysis and validation remain authoritative.

## 7. Post-session analysis

Do not block conversation turns on heavy pedagogical analysis.

At roleplay completion:

```text
session transcript + scenario objective + learner targets
→ structured pedagogical analysis
→ validation
→ FeedbackItems + LearningEvidence
→ learner state update
→ ReviewItems
```

Some work can run asynchronously if feedback latency remains acceptable.

## 8. Daily Mission scheduler

A scheduled job computes/persists a DailyMission before the user’s notification window, or lazily on first open if no mission exists.

Workflow:

```text
user local time/preferences
+ active goals
+ due review
+ recent history
→ select mission
→ persist DailyMission
→ send localized push
→ deep link to mission
```

## 9. Provider abstraction

Create interfaces such as:

- `ConversationModelProvider`
- `PedagogyAnalysisProvider`
- `SpeechRecognitionProvider`
- `SpeechSynthesisProvider`
- `RealtimeVoiceProvider`
- `PushProvider`

This keeps model/provider changes from contaminating domain logic.

## 10. Context Builder

Build only context relevant to the current learning task:

- Scenario definition/version;
- session state;
- learner level;
- relevant SkillStates;
- due ReviewItems;
- selected ErrorPatterns;
- recently learned VocabularyStates;
- learning preferences.

Never send all past transcripts by default.

## 11. Data layer

Postgres tables are sufficient for MVP. Use pgvector only if/when semantic retrieval of learning examples demonstrably helps. Do not introduce a graph database yet.

Object storage may hold temporary audio and scenario assets. Raw learner audio is deleted on the next calendar day by default, with a user-configurable retention setting. Deletion jobs must be idempotent and auditable; transcripts and derived learning evidence have separate lifecycle controls.

## 12. Security

- backend-held AI provider secrets;
- row-level authorization / tenant ownership;
- short-lived signed URLs for private audio/assets;
- encryption in transit and platform encryption at rest;
- explicit deletion flow;
- redact secrets/PII from logs;
- rate limiting and abuse controls.

## 13. Observability

Track:

- end-to-end voice turn latency;
- STT/TTS/model failure rates;
- structured-output validation failures;
- Scenario abandonment points;
- post-session analysis latency;
- prompt/model/scenario version;
- learning-state mutation counts;
- notification delivery/open.

## 14. Deployment environments

- local
- development
- staging
- production

Scenario/content versions and AI prompt versions should be testable in staging before production.

## 15. Future reuse without overbuilding

Good reusable seams:
- SkillState / evidence interfaces;
- session state-machine pattern;
- adaptive planner interface;
- provider adapters;
- evaluation harness;
- notification scheduler.

Do not create generic “life memory,” external action tools, contact graphs, or multi-agent routing until a later product actually needs them.
