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
- explanation language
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

- `ScenarioSession.scenario_version` is immutable after creation.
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

## 6. Deletion and retention

Account deletion should cascade or anonymize according to policy. Raw learner audio defaults to deletion on the next calendar day and may be deleted earlier or retained longer only according to an explicit user setting. Store `deletion_due_at` per audio asset so scheduling remains deterministic if the setting changes. Deletion workers must be idempotent and auditable, including documented temporary derivatives/caches. Transcripts and derived learning evidence have separate retention policies and controls.
