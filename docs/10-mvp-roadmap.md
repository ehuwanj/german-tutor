# MVP Roadmap

## Guiding principle

Validate the full learning loop before expanding content breadth.

## Milestone 0 — Product/technical prototype

Goal: prove voice + roleplay + feedback quality.

Build:
- one hard-coded B1→B2 Scenario from the launch catalog;
- Realtime Voice spike plus a reliable push-to-talk fallback;
- transcript;
- post-session top-3 feedback;
- one spoken retry;
- developer-only session logs;
- German speech-provider benchmark: managed realtime baseline versus free/open-source STT/TTS baseline.

Exit criteria:
- conversation latency acceptable enough for testing;
- feedback is useful in manual evaluation;
- several spoken learner turns work reliably.

## Milestone 1 — Vertical learning slice

Build:
- auth;
- minimal onboarding;
- baseline speaking sample;
- 5–8 curated Scenarios;
- Scenario state machine;
- SkillState / ErrorOccurrence / VocabularyState;
- feedback + retry;
- basic Review queue;
- Today screen with recommendation.
- default next-day raw-audio deletion and retention setting;

Exit criteria:
- user’s second/third session is meaningfully influenced by the first.

## Milestone 2 — Daily habit loop

Build:
- DailyMission;
- notification permission/preferences;
- scheduled daily push;
- inactivity-aware recommendation;
- weekly speaking summary.

Exit criteria:
- notifications reliably deep-link to the intended mission;
- no duplicate/spam behavior across time zones;
- measurable conversion into speaking.

## Milestone 3 — Private beta

Build:
- the reviewed subset of the 40 authored Scenarios across all eight launch domains;
- adaptive difficulty;
- stronger learner progress UI;
- feedback dispute controls;
- AI evaluation harness;
- observability/cost dashboards;
- subscription scaffolding if needed.

Exit criteria:
- retained testers report that the app remembers weaknesses and creates useful repetition;
- correction dispute rate is within acceptable threshold;
- D7 retention and speaking frequency justify broader launch.

## Milestone 4 — Public MVP

Build/polish:
- 30+ high-quality Scenarios;
- robust voice reliability;
- privacy/account deletion;
- paywall/subscription;
- support/error handling;
- app-store readiness.

## Later, not before core validation

- formal exam mode;
- advanced pronunciation diagnostics;
- document-to-learning workflows;
- richer free conversation;
- social/community;
- additional languages.
