# Learner Memory Architecture v1

## 1. Scope rule

> **Remember me as a learner, not as a person.**

Phase 1 memory exists to improve German learning. It should not silently become a personal-life profile.

## 2. Persistent memory types

### 2.1 LearnerProfile

Relatively stable learning context:

- one selected learner/support language (BCP 47; Chinese by default);
- self-reported and estimated German level;
- primary learning goals;
- preferred scenario domains;
- typical session duration;
- correction preference;
- daily learning window.

### 2.2 SkillState

For each SkillDefinition:

- mastery;
- evidence count;
- estimate confidence;
- recent trend;
- last practice;
- next review;
- last unassisted spoken success.

### 2.3 ErrorOccurrence

One observed probable mistake, with:

- source transcript/message;
- category/skill;
- original/corrected form;
- confidence;
- context;
- user dispute status.

### 2.4 ErrorPattern

Aggregated persistent weakness hypothesis:

- normalized target;
- occurrence count across sessions;
- recent success count;
- priority;
- state: candidate / active / improving / resolved.

### 2.5 VocabularyState

Learning state for a lexical item/expression:

- recognition evidence;
- recall evidence;
- spoken production successes/failures;
- contexts;
- hint dependency;
- last production;
- next review;
- state.

### 2.6 LearningPreference

Examples:

- explain grammar in Chinese;
- correction sensitivity: balanced/intensive;
- preferred session duration;
- preferred domains.

### 2.7 Session/Learning history

Summary and evidence references, not only raw transcript:

- Scenario completed;
- speaking duration;
- objectives;
- feedback delivered;
- retry result;
- learning events emitted.

## 3. Non-memory source data

These are not automatically “memory”:

- raw audio;
- transcript;
- message history;
- uploaded content;
- arbitrary personal facts mentioned in roleplay.

They are source/evidence data and may have separate retention rules.

### Raw audio lifecycle

- Default: delete raw learner audio on the next calendar day after capture.
- User control: allow a disclosed retention choice, including delete-after-analysis where supported and longer retention only by explicit selection.
- A scheduled deletion job must be idempotent, auditable, and cover primary object storage plus documented temporary derivatives/caches.
- Provider-side retention must be assessed separately; the UI must not imply deletion from a third party unless the applicable provider configuration or contract supports it.
- Deleting raw audio does not automatically delete the transcript or derived learning evidence; those data classes need separate, visible controls.
- If audio needed for pending analysis is deleted or unavailable, the pipeline must fail safely and must not fabricate pronunciation evidence.

## 4. Memory write pipeline

```text
Voice/Conversation
      ↓
Transcript + session state
      ↓
Post-session analysis
      ↓
Learning evidence candidates
      ↓
Validation / confidence / policy
      ↓
Persist occurrences + evidence
      ↓
Aggregate learner state
      ↓
Create review items / planner signals
```

### Rules

- A single error occurrence does not immediately become a “known weakness.”
- AI-generated fields must validate against schema.
- Every persistent update stores provenance.
- User-disputed feedback does not strengthen a pattern.
- Sensitive/unrelated personal information is ignored for learner memory.

## 5. Retrieval

Use structured retrieval first.

For Scenario planning, fetch:

- learner level/goals;
- top weak relevant skills;
- due review items;
- recently learned expressions;
- recent scenario history;
- correction preference.

Semantic/vector retrieval may later help find similar past expressions or transcript examples, but should not be the foundation of basic learner state.

## 6. Memory conflict/update

Examples:

### German level changes

Keep historical assessments, but LearnerProfile points to current estimate.

### Error pattern improving

Do not delete evidence. Update pattern status from active → improving → resolved as successful production accumulates.

### User preference changes

Latest explicit preference overrides prior value with audit history.

## 7. Forgetting/decay

Different memory types decay differently.

- Session history: retained according to product/privacy settings.
- Error patterns: relevance declines with repeated successful use.
- Skill state: confidence can decay if not observed for a long period.
- Vocabulary: review urgency increases with time; mastery estimate may become less certain.
- Preferences: stable until changed.

## 8. Provenance

Every derived state update should be traceable to:

- session_id;
- message/utterance/evidence_id where possible;
- analysis model + prompt version;
- timestamp;
- confidence.

This supports debugging, evaluation, and user trust.

## 9. Context assembly

A Scenario request should not receive the learner’s entire history. Build a minimal learning context:

```text
Scenario definition
+ current objective
+ learner level
+ relevant weak skills
+ due review targets
+ recently learned expressions
+ correction preference
+ recent scenario continuity if needed
```

## 10. User controls

Phase 1 should provide a simple “My Learning Profile” view where the learner can see/reset:

- estimated level;
- learning goals;
- active focus areas;
- recurring error categories;
- remembered vocabulary/review state;
- learning preferences.

Detailed raw system state can remain developer-only initially, but account deletion and learning-history reset must be supported.

## 11. Future compatibility

Do not use generic `memory(text, embedding)` as the primary design. Structured learner memory can later coexist with a broader Personal Context system, but Phase 1 schemas should remain explicitly learning-centric.
