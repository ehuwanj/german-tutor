# Learning Rules v1 — quantitative specification

**Status:** decided baseline for the first vertical slice
**`learningRulesVersion`:** 1

## 0. How to use this document

`docs/01-learning-architecture.md` states the pedagogy in qualitative terms ("strong positive", "should be tuned"). That is not implementable. This document fixes every constant the code needs, so mastery updates, error-pattern promotion, review spacing, recommendation ranking, and turn counting are deterministic and testable.

Rules:

1. Every constant here belongs to `learningRulesVersion`. Application code reads them from one exported, frozen configuration object in `packages/domain`, never as inline literals.
2. Every persisted row produced by these rules stores the `learningRulesVersion` that produced it.
3. Changing any constant is a version bump plus a migration note. Historical rows keep their original version so past behavior stays explainable.
4. These are committed defaults, not final truth. They are tuning targets for the evaluation harness (`docs/17-operations-and-content-workflow.md` §4). "Tune later" is allowed; "undefined now" is not.
5. All learning functions are pure: `(currentState, evidence, now) → newState`. No I/O, no provider calls, no clock reads inside the function.

---

## 1. Error category vocabulary

`ErrorOccurrence.category` is a closed enum, not free text. Free text makes `error_patterns.normalized_key` unaggregatable, which breaks the entire "remembers what I keep getting wrong" promise.

| Category | Scope | Common Chinese-L1 transfer |
|---|---|---|
| `case.nominative_accusative` | subject/object case confusion | yes |
| `case.dative` | dative marking, incl. indirect object | yes |
| `case.genitive` | genitive forms | no |
| `case.after_preposition` | wrong case governed by a preposition | yes |
| `preposition.choice` | wrong preposition lexeme | yes |
| `preposition.verb_collocation` | wrong preposition for a verb (`warten auf`) | yes |
| `word_order.main_clause_v2` | verb-second violations | yes |
| `word_order.subordinate_verb_final` | verb position after `weil`/`dass`/`obwohl` | yes |
| `word_order.verb_bracket` | separated prefix / participle placement | yes |
| `word_order.time_manner_place` | adverbial ordering | yes |
| `verb.conjugation` | person/number agreement | yes |
| `verb.tense_choice` | Perfekt vs Präteritum vs Präsens misuse | yes |
| `verb.aux_haben_sein` | wrong auxiliary | no |
| `verb.reflexive` | missing or wrong reflexive pronoun | yes |
| `verb.modal_usage` | modal semantics/placement | no |
| `article.gender` | wrong grammatical gender | yes |
| `article.missing_or_extra` | omitted or inserted article | yes |
| `noun.plural` | plural formation | yes |
| `adjective.ending` | attributive adjective endings | yes |
| `pronoun.reference` | wrong or ambiguous pronoun | no |
| `negation.form_or_position` | `nicht`/`kein` choice and placement | yes |
| `lexis.word_choice` | wrong word, meaning still guessable | yes |
| `lexis.false_friend` | misleading cognate or loan | no |
| `lexis.register` | too formal/informal for the situation | yes |
| `pragmatics.politeness` | face-threatening or overly blunt phrasing | yes |
| `pragmatics.directness` | request/disagreement framing | yes |
| `discourse.cohesion` | missing connectors, list-like speech | yes |
| `fluency.fragmentation` | abandoned or restarted clauses | yes |
| `comprehension.breakdown` | learner misunderstood the tutor | n/a |
| `pronunciation.comprehensibility` | utterance hard to understand, cause not localized | yes |
| `pronunciation.segmental` | specific sound contrast, only when localizable | yes |
| `pronunciation.stress_or_prosody` | word/sentence stress, only when localizable | yes |

Rules:

- A model may not invent a category. Analysis output is validated against this enum; an unrecognized category quarantines the candidate (`docs/14-ai-prompt-and-output-contracts.md` §6).
- `pronunciation.segmental` and `pronunciation.stress_or_prosody` require `localizationConfidence ≥ 0.8` **and** an utterance-level audio-quality flag of `ok`. Otherwise downgrade to `pronunciation.comprehensibility`.
- `normalizedKey = "{category}|{skillKey ?? 'none'}|{normalizedTargetForm}"`, where `normalizedTargetForm` is the corrected form lowercased, trimmed, punctuation-stripped, and reduced to its lemma sequence. Maximum 120 characters.

---

## 2. Meaningful spoken turn

This is the most load-bearing definition in the product. It gates Scenario completion, the north-star metric, and evidence eligibility. The classification function runs server-side, but under the direct-WebRTC topology its inputs originate from provider events relayed by the client unless a trusted provider sideband channel is available. Persist `sourceTrust` with every utterance (`client_relayed`, `provider_attested`, or `server_observed`). Client-relayed measurements are adequate for learning UX and analytics with uncertainty, but are not a hostile-client billing authority.

### 2.1 Inputs per learner utterance

- `speechMs` — learner voice activity duration, excluding leading/trailing silence and excluding any overlap with tutor audio playback.
- `transcript` — finalized provider transcript.
- `contentTokens` — transcript tokens after removing filler-only tokens (`äh`, `ähm`, `hm`, `mhm`, `ja`, `okay`, `ok`, `genau`, `also` when standalone) and punctuation.
- `modality` — `speech` or `text`.
- `asrConfidence` — provider confidence when available, else `null`.

### 2.2 Classification

| Class | Condition | Counts toward turn minimum | Evidence eligible | Counts toward speaking minutes |
|---|---|---|---|---|
| `noise` | `speechMs < 400` or `contentTokens == 0` | no | no | no |
| `substantive` | otherwise, `speechMs ≥ 4000` and `contentTokens ≥ 12` | yes | yes, and is evidence for `fluency.longer_answer` | yes |
| `meaningful` | otherwise, `speechMs ≥ 1200` and `contentTokens ≥ 3` | **yes** | yes | yes |
| `minimal` | every remaining non-noise utterance | no | yes, weight ×0.5 | yes |

Evaluate the rows in the order shown. The predicates are therefore exhaustive and mutually exclusive; every finalized speech utterance receives exactly one class.

### 2.3 Additional rules

- `noise` utterances are not persisted as messages. Count them per session; more than 6 raises a `voice_input_quality` operational signal.
- Per-utterance speaking time is capped at **90 s** when accumulating `learnerSpeakingSeconds`. A longer single utterance is a hot-mic or misattribution symptom, and is flagged.
- Barge-in counts: learner speech interrupting the tutor is classified normally, using only the non-overlapping portion for `speechMs`.
- `modality = text` never counts toward the turn minimum and never produces `spoken_*` evidence kinds. It may produce `recognition_success` evidence.
- If `asrConfidence` is present and below `0.45`, the utterance may count toward the turn minimum but is **not** evidence eligible, because the transcript is unreliable.
- A retry attempt is classified by the same rules but recorded separately; it does not increase the roleplay turn count.

### 2.4 Speaking minutes

`meaningfulSpeakingSeconds = Σ speechMs of minimal + meaningful + substantive learner utterances / 1000`, capped per utterance as above. Tutor audio, hint reading, and playback time are excluded. This is the quantity reported in Progress, used for the north-star metric, and metered for entitlements (`docs/15-cost-metering-and-monetization.md` §4).

---

## 3. Mastery model

### 3.1 State

Per `(userId, skillId)`: `mastery` *m* ∈ [0.02, 0.98], `estimateConfidence` *c* ∈ [0, 0.95], `evidenceCount`, `trend`, `lastPracticedAt`, `lastUnassistedSpokenSuccessAt`, `nextReviewAt`.

### 3.2 Seeding

At baseline assessment, for each skill in the launch graph, given the learner's estimated CEFR band:

| Relation of estimated CEFR to skill band | seed *m* | seed *c* |
|---|---|---|
| estimate above `cefrMax` | 0.65 | 0.20 |
| estimate inside `[cefrMin, cefrMax]` | 0.45 | 0.20 |
| estimate below `cefrMin` | 0.25 | 0.15 |

Baseline-observed errors additionally apply one negative evidence update each.

### 3.3 Evidence weight

Base signed weight *w* by evidence kind:

| Evidence kind | *w* |
|---|---|
| `spoken_unassisted_success` | +1.00 |
| `spoken_hinted_success`, hint level 1 | +0.60 |
| `spoken_hinted_success`, hint level 2 | +0.35 |
| `spoken_hinted_success`, hint level 3 | +0.15 |
| `self_correction` | +0.50 |
| `task_success` for a skill the objective required | +0.40 |
| `recognition_success` | +0.15 |
| `spoken_error`, occurrence confidence ≥ 0.70 | −0.80 |
| `spoken_error`, occurrence confidence 0.50–0.69 | −0.30 |
| `spoken_error`, occurrence confidence < 0.50, or disputed | 0.00 |

### 3.4 Effective evidence

```text
quality   = analysisConfidence            // 0..1, from validated analysis output
modality  = 1.0 (speech) | 0.5 (text)
difficulty= 0.85 (easy) | 1.00 (standard) | 1.15 (hard)
repeat    = 1.0 first evidence of this kind for this skill in this session,
            0.4 for each subsequent one in the same session
e = w * quality * modality * difficulty * repeat      // clamped to [-1, 1]
```

### 3.5 Update

```text
alpha = 0.10 + 0.30 * (1 - c)             // 0.10..0.40; move faster when unsure
m' = m + alpha * |e| * (1 - m)            if e > 0
m' = m - alpha * |e| * m                  if e < 0
m' = clamp(m', 0.02, 0.98)

c' = min(0.95, c + 0.12 * |e| * independence)
     independence = 1.0 if this is the first evidence for the skill in this session
                    or the previous evidence was ≥ 3 turns earlier,
                    else 0.4
evidenceCount' = evidenceCount + 1
```

Bounded multiplicative form is deliberate: no clamping artifacts, diminishing returns near the bounds, and a single negative event cannot erase established mastery.

**Confidence decay.** A nightly sweep applies, per full 14 days since `lastPracticedAt`: `c' = max(0.15, c * 0.90)`. `mastery` is never decayed — the estimate becomes less certain, the learner is not punished. Decay shortens `nextReviewAt` instead.

### 3.6 Trend and display

- `trend`: compare *m* to the value 14 days ago. `improving` if Δ ≥ +0.05, `declining` if Δ ≤ −0.05, `stable` otherwise, `unknown` when there is no 14-day-old snapshot or `evidenceCount < 3`.
- **Display gate:** show a skill band to the user only when `c ≥ 0.40` **and** `evidenceCount ≥ 3`. Otherwise show "还在收集证据" and no band.
- Bands: *m* < 0.35 `needs practice`; 0.35–0.60 `developing`; 0.60–0.80 `mostly reliable`; ≥ 0.80 `reliable`.
- Never render *m*, *c*, or any 0–100 score to the learner (decision backlog §6).

---

## 4. Vocabulary staging

Stages: `unknown → recognized → understood → recalled → produced → reliable`.

| Transition | Gate |
|---|---|
| `unknown → recognized` | 1 exposure in a session |
| `recognized → understood` | 1 comprehension success in context, or 1 `recognition_success` |
| `understood → recalled` | 1 recall success with hint level ≤ 2 |
| `recalled → produced` | 1 spoken production success with hint level ≤ 1 |
| `produced → reliable` | 2 spoken unassisted (hint 0) successes across ≥ 2 distinct sessions, ≥ 3 days apart, with no failure in the last 2 attempts |

Demotion: 2 consecutive spoken production failures drop exactly one stage, with a floor at `understood`. A single failure never demotes.

`currentHintDependencyLevel` records the highest hint level required in the learner's two most recent attempts for this item. It is set to the used hint level after a hinted attempt and resets to `0` after an unassisted success. Hint dependency for review prioritization is `currentHintDependencyLevel / 3`. Historical hint events remain immutable in `HintEvent`; this derived field is not an all-time maximum.

---

## 5. Error patterns

`ErrorOccurrence` is raw evidence and is always persisted. `ErrorPattern` is an aggregated hypothesis with a lifecycle.

### 5.1 Qualifying occurrence

Confidence ≥ 0.70, not disputed, category not `comprehension.breakdown`, and the source utterance evidence-eligible per §2.3.

### 5.2 Lifecycle

| From | To | Condition |
|---|---|---|
| — | `candidate` | first qualifying occurrence for the `normalizedKey` |
| `candidate` | `active` | ≥ 2 qualifying occurrences in ≥ 2 **distinct sessions** within 30 days |
| `active` | `improving` | 2 unassisted spoken successes on the pattern's skill and no qualifying occurrence for 7 days |
| `improving` | `resolved` | 2 further unassisted successes across ≥ 2 sessions and no qualifying occurrence for 21 days |
| any | `active` | a new qualifying occurrence; `recentSuccessCount` resets to 0 |

Nothing is ever deleted. `resolved` patterns stay as history and can reactivate.

### 5.3 Priority

Evaluate in order:

1. `low` when the last occurrence is older than 60 days; stale evidence cannot remain urgent.
2. `low` when mean occurrence confidence is below 0.80, unless the pattern blocked a scenario objective.
3. `high` when `occurrenceCount ≥ 3`, the pattern blocked a scenario objective, or its skill is in the learner's active goal domain.
4. `medium` otherwise.

### 5.4 Disputes

A `not_an_error` rating sets `disputed = true` on the occurrence and every `LearningEvidence` row derived from it, and reverses that evidence's mastery contribution by replaying the skill's evidence chain (mastery is recomputable from evidence by design). If disputed occurrences reach half or more of a pattern's total, the pattern is forced back to `candidate` and suppressed from feedback selection and recommendation scoring until a new undisputed qualifying occurrence appears.

---

## 6. Objective completion detection

Deterministic first; the model may only fill semantic gaps.

1. During roleplay, every finalized turn is run against the scenario's lexical matchers (`lexical_any`, `lexical_all`, `lexical_regex`), case-insensitive and diacritic-normalized. A satisfied check is persisted with its source message ID.
2. A `learner_produced` check may only be satisfied by a learner utterance that is evidence eligible; a `tutor_provided` check only by a tutor turn.
3. `semantic` checks are left pending during roleplay and resolved by post-session analysis.
4. Post-session analysis **may satisfy** pending checks. It **may not** un-satisfy a check already satisfied deterministically, and it may not add or rename checks.
5. `objectivesMet = every objective in completionConditions.requiredObjectiveKeys has all its checks satisfied`.
6. Roleplay may transition to `roleplay_complete` when `meaningfulTurns ≥ minMeaningfulSpokenTurns`. If required objectives are unmet, the session completes with `taskSuccess = partial`; it is not marked failed, and feedback names the missed objective.
7. At `maxDurationSeconds`, the tutor closes the scene and the session completes with whatever checks are satisfied.
8. If `meaningfulTurns < minMeaningfulSpokenTurns`, the UI offers "continue 2 more turns" or saves the session incomplete. It must not report the Scenario as completed (`docs/11-ux-flows.md` §7).

---

## 7. Review scheduling

### 7.1 Item creation

At session commit, create at most one review item per target:

- each `candidate` or `active` ErrorPattern touched this session → `review_type = correction_rebuild`;
- each accepted new-expression candidate → `recall_from_intent`;
- each skill receiving negative evidence → `mini_roleplay`;
- the session's retry target, if the retry failed → `spoken_production`, due same day.

Creation is idempotent on `(userId, sourceType, sourceId, learningRulesVersion)`.

### 7.2 Ladder

Interval index *i* over `[0, 1, 3, 7, 14, 30]` days. `i = 0` means the in-session retry.

| Result | Next index | Interval adjustment |
|---|---|---|
| unassisted success | `i + 1` | ×1.0 |
| success with hint 1 | `i + 1` | ×0.6 |
| success with hint 2 or 3 | `i` unchanged | ×1.0 |
| failure | `max(0, i - 2)` | due tomorrow |

Applied jitter: ±20 %, deterministic from a hash of `(reviewItemId, i)` so scheduling is reproducible in tests. Retire an item (`status = retired`) after 2 consecutive unassisted successes at `i = 5`. A retired item can be recreated only by a new qualifying occurrence.

### 7.3 Daily queue

At most **12** items surfaced per learner per day, ranked by:

```text
reviewScore = 0.35 * overdueRatio        // clamp(daysOverdue / intervalDays, 0, 1)
            + 0.25 * weaknessPriority    // high 1.0 | medium 0.6 | low 0.3
            + 0.20 * goalRelevance       // 1.0 if skill domain matches active goal
            + 0.10 * hintDependency      // currentHintDependencyLevel / 3
            + 0.10 * crossScenarioUtility// share of catalog domains using the skill
```

Never show a backlog count to a returning inactive learner (`docs/11-ux-flows.md` §3).

---

## 8. Recommendation scoring

```text
score = 0.30 * goalRelevance
      + 0.25 * dueTargetCoverage
      + 0.20 * weaknessPriority
      + 0.10 * productionNeed
      + 0.10 * novelty
      - 0.15 * repetitionPenalty
      - 0.20 * difficultyMismatch
      - 0.10 * durationMismatch
```

All terms normalized to [0, 1]:

| Term | Definition |
|---|---|
| `goalRelevance` | 1.0 if the scenario domain equals the active goal domain, 0.5 if adjacent, 0 otherwise |
| `dueTargetCoverage` | share of the learner's top-5 due review targets weavable into this scenario |
| `weaknessPriority` | max priority of the learner's `active` patterns among the scenario's `feedbackFocusHints` (high 1.0 / medium 0.6 / low 0.3 / none 0) |
| `productionNeed` | 1 − (unassisted spoken successes in the last 7 days / 10), clamped |
| `novelty` | 1.0 if never attempted, 0.5 if attempted once, 0 if ≥ 2 times |
| `repetitionPenalty` | 1.0 if same `scenarioKey` within the last 3 sessions, 0.5 within 7, else 0 |
| `difficultyMismatch` | \|scenarioMidBandIndex − estimatedBandIndex\| ÷ 2, clamped |
| `durationMismatch` | \|estimatedMinutes − preferredSessionMinutes\| ÷ preferredSessionMinutes, clamped |

Ties break toward the higher `novelty`, then the lower `estimatedMinutes`.

The empty-state rule: with no learning evidence, `weaknessPriority` and `dueTargetCoverage` are 0, so ranking falls back to goal relevance and duration fit — which produces the "high-success starter Scenario" behavior `docs/11-ux-flows.md` §3 requires, with no special-case code.

### 8.1 "Why this?" copy

Generated from the two highest-contributing terms using fixed localized templates, never free model prose (`docs/19-implementation-plan.md` Phase G step 3):

| Term | zh template |
|---|---|
| `goalRelevance` | 「和你的目标（{goal}）直接相关」 |
| `dueTargetCoverage` | 「今天该复习：{targetName}」 |
| `weaknessPriority` | 「上次 {patternName} 还不太稳，这个场景能再用一次」 |
| `productionNeed` | 「你最近说得比较少，这个场景开口机会多」 |
| `novelty` | 「一个你还没练过的新场景」 |

---

## 9. Daily Mission selection

Exactly one mission per `(userId, localDate)`. Deterministic policy, evaluated in order:

1. an incomplete session from the last 48 h exists → `resume`;
2. inactive ≥ 8 days → `scenario`, restricted to previously completed scenarios with `taskSuccess = full`, easy difficulty ("friendly restart", no backlog);
3. inactive 3–7 days → `scenario`, top-ranked with `difficultyMismatch = 0`;
4. ≥ 5 review items due and last session was < 48 h ago → `review` followed by 2 minutes of speaking;
5. a failed retry from the last session exists → `micro_speaking` on that target;
6. otherwise → `scenario`, top of §8 ranking.

Duration target is `preferredSessionMinutes`, clamped to [5, 10]. If the learner dismissed the previous two missions, the next mission's duration target is halved and floored at 2 minutes.

---

## 10. Feedback selection

Rank candidate feedback items by:

```text
feedbackScore = 0.35 * communicationImpact   // blocked objective 1.0 | hindered 0.6 | cosmetic 0.2
              + 0.25 * recurrence            // min(patternOccurrenceCount, 4) / 4
              + 0.20 * targetAlignment       // 1.0 if in scenario targetSkillKeys or feedbackFocusHints
              + 0.20 * correctionConfidence
```

Emit at most **3** items (1 for a `micro_speaking` mission). Suppress an item when `correctionConfidence < 0.60`, when its pattern is disputed-suppressed (§5.4), or when the same pattern was surfaced in each of the last 2 sessions without an intervening failure — repetition without new evidence reads as nagging. Every session emits exactly one strength and exactly one retry task, even at `taskSuccess = partial`.

---

## 11. Invariants to test

These are the assertions the Phase B/F/G test suites must contain:

1. A session cannot reach `completed` with `meaningfulTurns < minMeaningfulSpokenTurns`.
2. A single occurrence never yields an `active` ErrorPattern.
3. Two occurrences within one session never yield an `active` ErrorPattern.
4. A disputed occurrence leaves mastery identical to the value before that occurrence was applied.
5. `recognition_success` alone never advances vocabulary past `recalled`.
6. Text-modality input never produces `spoken_*` evidence and never counts toward the turn minimum.
7. Replaying an analysis with the same `(sessionId, analysisVersion)` produces zero additional mutations.
8. Recomputing `SkillState` from the full evidence chain reproduces the stored value within 1e-9.
9. Every persisted evidence, occurrence, feedback, and review row carries `learningRulesVersion` and provenance.
10. The second recommendation after a first session differs from the first when the first session produced negative evidence.
11. Confidence decay never changes `mastery`.
12. A skill band is never displayed while `c < 0.40` or `evidenceCount < 3`.
