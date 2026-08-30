# Data Model v1

## 1. Design goals

- learner-centric, not generic memory-centric;
- evidence/provenance for AI-derived state;
- supports speaking Scenarios and review;
- simple enough for Postgres/Supabase;
- extensible later without premature Personal AI abstractions.

## 2. Core entities

### User / Profile
Authentication identity plus app-level learner settings.

### LearnerProfile
- current self-reported CEFR
- current estimated CEFR
- learner language (one BCP 47 tag, Chinese by default, used for coaching
  explanations and available UI copy)
- active goal
- correction mode
- daily learning window
- notification settings
- raw audio retention policy (default: delete next calendar day)

### SkillDefinition
Curated skill graph node.

Fields:
- key
- name
- parent skill
- category
- CEFR min/max
- description

### SkillState
Per user + skill:
- mastery
- confidence
- evidence count
- trend
- last practiced
- next review
- last unassisted spoken success

### VocabularyItem
Canonical lexical item/expression.

### VocabularyState
Per user + item:
- state
- recognition/recall/production counts
- failure counts
- hint dependency
- last seen/produced
- next review

### ErrorOccurrence
Atomic evidence of a likely error.

### ErrorPattern
Aggregated recurring issue.

### ScenarioDefinition
Versioned curated Scenario template.

Learner-facing authored labels use JSON localization maps keyed by BCP 47 tags
(for example `{"zh-CN":"看房","en-US":"Apartment viewing"}`). German target
content stays in dedicated German fields and is never translated. During the
compatibility migration, legacy `*_zh` columns remain readable, but adding a
language must never require adding another language-specific database column.

### ScenarioSession
Personalized runtime instance.

### Conversation / Message
Interaction record linked to a session.

### LearningEvidence
Normalized evidence used by mastery update logic.

### FeedbackItem
User-facing selected feedback plus helpful/disputed response.

### ReviewItem
Scheduled learning task created from evidence/pattern/vocabulary.

### DailyMission
One recommended daily activity.

### LearningGoal
User goal with domain/priority/status.

### Assessment
Baseline or later checkpoint estimate.

### AIExecution
Operational audit for structured AI calls: provider/model/prompt version, latency, status, cost metadata where allowed.

### AudioAsset
Temporary raw or derived audio metadata, without embedding audio in Postgres:
- owner/session/message reference;
- object-storage key;
- provider/source;
- created_at and deletion_due_at;
- retention policy snapshot;
- lifecycle state: active / deletion_pending / deleted / deletion_failed;
- deletion attempt/audit metadata that does not retain audio content.

### ScenarioObjectiveCheck
Per-session state of one objective completion check: matcher kind, required flag, satisfied flag, whether it was satisfied deterministically or by analysis, and the source message. This is what makes objective completion reproducible (`docs/13-learning-rules.md` §6).

### SessionAnalysis
One applied post-session analysis, unique on `(scenarioSessionId, analysisVersion)`. This uniqueness is the idempotency guarantee for at-least-once Cloud Tasks delivery.

### HintEvent
One hint request: level, turn index, target skill. Hint level is an input to evidence weighting, so it must be recorded per event rather than only as a maximum.

### SkillStateSnapshot
Daily `(user, skill, date)` mastery/confidence snapshot, so `trend` has a real 14-day comparison point instead of an inferred one.

### QuarantinedAiOutput
Rejected analysis candidates with the rejection reason, retained for model-quality review and purged on a schedule. Never shown to the learner, never applied to state.

### LearnerStateMutation
Append-only audit of every change to persistent learner state: before/after, cause, provenance, rule version.

### CommandIdempotency
Stored `Idempotency-Key` results for retriable mutations, so a lost response cannot duplicate state.

### Entitlement
Per-user tier, window, enforced session limit, optional speaking-seconds soft target, subscription status, and operations flag. Direct WebRTC does not make client-relayed seconds a secure entitlement counter.

### UsageLedgerEntry
Append-only record of speaking and billable audio seconds per session. Remaining allowance is a query over this table, never a mutable counter (`docs/15-cost-metering-and-monetization.md` §5.2).

### UsageReconciliation
Divergence between provider-reported usage and the ledger, with resolution state.

### PushToken / NotificationSend
Device tokens, and one row per notification with a unique `(user, localDate, kind='daily_mission')` constraint — the database-level duplicate guard for cross-timezone scheduling (`docs/17-operations-and-content-workflow.md` §2).

### DeletionAudit
Per-request deletion record holding category counts and processor confirmations, and no deleted content.

## 3. Key relationships

```text
User
├── LearnerProfile
├── SkillState ── SkillDefinition
├── VocabularyState ── VocabularyItem
├── ErrorOccurrence ── ErrorPattern?
├── LearningGoal
├── ScenarioSession ── ScenarioDefinition
│   ├── Conversation ── Message
│   ├── FeedbackItem
│   └── LearningEvidence
├── ReviewItem
├── DailyMission
└── Assessment
```

## 4. Important invariants

The authoritative implementation is `supabase/migrations/001_initial_schema.sql`; the constraints below are encoded there wherever a database constraint can express them.

- `ScenarioSession.scenario_version` is immutable after creation.
- A user has at most one session in `roleplay_active` or `retry_active` (partial unique index).
- `ErrorPattern.status = 'active'` requires `distinct_session_count >= 2` (check constraint).
- One `DailyMission` and at most one proactive `NotificationSend` per `(user, local_date)`.
- `AudioAsset.deletion_due_at` is set at creation from a snapshot of the retention policy, so scheduling stays deterministic when the setting later changes.
- `usage_ledger`, `ai_executions`, `learner_state_mutations`, and `deletion_audit` are append-only, enforced by trigger.
- Every derived row carries `learning_rules_version`; AI-derived rows also carry prompt and model identifiers.
- A `LearningEvidence` row always has provenance.
- Aggregated `SkillState` can be recomputed from evidence in principle.
- `ErrorPattern` cannot be created as confirmed from a single low-confidence occurrence.
- `FeedbackItem` may be disputed by user; disputed items should not strengthen learner state.
- Typed message and spoken message evidence are distinguishable.
- Speaking duration excludes AI audio.
- Raw audio defaults to deletion on the next calendar day; a retention change applies according to the disclosed product policy and is recorded in the audit trail.

## 5. Event taxonomy

Suggested analytics/learning events:

- onboarding_completed
- baseline_speaking_started/completed
- daily_mission_created/opened/started/completed
- scenario_started/completed/abandoned
- learner_spoken_turn
- hint_used
- feedback_viewed/helpful/disputed
- retry_started/succeeded/failed
- learning_evidence_recorded
- skill_state_updated
- review_item_due/completed
- notification_sent/opened
- raw_audio_deletion_scheduled/succeeded/failed
- entitlement_blocked
- voice_error
- analysis_failed

Property contracts for each event are in `docs/17-operations-and-content-workflow.md` §5; an event without a registered schema must fail typecheck.

## 6. Deletion and retention

Account deletion should cascade or anonymize according to policy. Raw learner audio defaults to deletion on the next calendar day and may be deleted earlier or retained longer only according to an explicit user setting. Store `deletion_due_at` per audio asset so scheduling remains deterministic if the setting changes. Deletion workers must be idempotent and auditable, including documented temporary derivatives/caches. Transcripts and derived learning evidence have separate retention policies and controls.
