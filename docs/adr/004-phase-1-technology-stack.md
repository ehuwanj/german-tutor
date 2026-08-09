# ADR 004: Phase 1 technology stack

## Status

Accepted — 2026-08-08

## Context

The product and learning architecture are implementation-ready, but the previously recommended technology stack had not been recorded as an accepted decision. The first vertical slice needs a stable default while preserving portability for AI and speech providers whose quality, latency, cost, and data-handling characteristics still require validation.

## Decision

Phase 1 will use:

- React Native, Expo, and TypeScript for the mobile application;
- Supabase/Postgres for database, authentication, storage, and applicable realtime capabilities;
- an independent Node.js 24 LTS TypeScript REST service on Google Cloud Run containing the Learning Orchestrator;
- Supabase Edge Functions only for auxiliary Supabase-local hooks or scheduled integrations;
- backend-owned provider adapters for LLM, pedagogical analysis, STT, TTS, realtime voice, and push notifications;
- the OpenAI API as the initial managed AI baseline and OpenAI Realtime as the Phase 1 primary realtime voice provider;
- a vendor-neutral `RealtimeVoiceProvider` boundary that preserves migration to ElevenLabs;
- push-to-talk as the reliable MVP voice fallback;
- faster-whisper and Piper as the open-source German STT/TTS benchmark baseline;
- Expo Notifications for push notifications;
- Google Cloud Tasks for retryable per-item work and Cloud Scheduler for periodic sweeps, with job state and idempotency records persisted in Postgres;
- event-based product and learning analytics.

OpenAI Realtime is the accepted Phase 1 implementation default, not an irreversible domain dependency. ElevenLabs is the first managed challenger and migration option. Vendor SDKs, event types, model identifiers, session configuration, and transport details must remain inside adapters and must not enter domain code or persisted learning events. Any later switch must use the German B1/B2 benchmark described in the platform architecture.

## Consequences

- The first vertical slice has one default implementation path across mobile, backend, data, notifications, and asynchronous work.
- TypeScript can be shared across domain contracts, validation, mobile, and backend services.
- Supabase is the default operational foundation; additional databases, Kafka, graph databases, or general agent frameworks require demonstrated need.
- Provider portability remains an architectural requirement, not a reason to delay implementation.
- Library-level choices not covered here—routing, UI components, state management, validation, testing, observability vendor, and deployment host—must be selected separately when their implementation work begins.
