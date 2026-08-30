# Application Service Contracts v1

These are domain-level contracts, not final HTTP routes. They define what the app/backend must be able to do while keeping transport and AI providers replaceable.

## 1. OnboardingService

### `completeLearnerSetup(input)`
Input:
- one selected learner language (BCP 47; Chinese default)
- self-reported CEFR
- goals
- correction mode
- preferred session duration
- timezone/daily window

Output:
- LearnerProfile
- onboarding next step

### `recordBaselineSpeaking(session)`
Produces:
- Assessment
- initial LearningEvidence
- candidate SkillState updates

## 2. DailyMissionService

### `getOrCreateDailyMission(userId, localDate)`
Inputs:
- profile/goals
- due review
- recent speaking history
- scenario history

Output:
- one persisted DailyMission
- human-readable recommendation reason

Must be idempotent for `(userId, localDate)`.

## 3. ScenarioService

### `recommendScenarios(userId, filters?)`
Returns ranked ScenarioDefinition summaries and optional “why recommended” reasons.

### `createScenarioSession(userId, scenarioKey)`
Creates immutable reference to Scenario definition/version and personalization targets.

## 4. VoiceSessionService

### `startRoleplay(sessionId)`
Transitions BRIEFED → ROLEPLAY_ACTIVE.

### `submitLearnerUtterance(sessionId, audio/text metadata)`
Returns normalized learner transcript/evidence metadata and the next tutor turn.

The domain output should not expose provider-specific event formats.

### `useHint(sessionId, level)`
Records hint event and returns only the requested support level.

### `completeRoleplay(sessionId)`
Checks minimum speaking evidence and objective state; moves to ROLEPLAY_COMPLETE or requests more interaction.

Both inputs are server-derived: meaningful turns from the utterance classification in `docs/13-learning-rules.md` §2, objective state from the deterministic checks in §6. Neither comes from the client or the roleplay model.

### `initializeRealtimeCall(sessionId, sdpOffer)`
Validates session-count entitlement, active-session uniqueness, rate limits, and ownership; then combines the SDP offer with trusted provider configuration and initializes the call through the provider's unified server endpoint. Returns the SDP answer and an opaque application call handle. The client receives no standard provider key or reusable client secret (`docs/15-cost-metering-and-monetization.md` §4.1–§4.2).

### `reportSessionUsage(sessionId, cumulativeSeconds)`
Accepts advisory client heartbeats. Monotonic and clamped; never authoritative for metering or metrics.

### `settleSessionUsage(sessionId)`
Applies the deterministic classifier to finalized utterance metadata, preserves each input's `sourceTrust`, and writes one append-only `usage_ledger` row for learning analytics and cost estimation. Client-relayed timing is not hostile-client billing authority. Idempotent on `(sessionId, 'settlement')`.

## 5. AnalysisService

### `analyzeCompletedSession(sessionId)`
Input context:
- Scenario definition/version
- transcript/utterances
- target skills/review items
- relevant learner state

Validated output:
- task success
- strengths
- ErrorOccurrences
- LearningEvidence
- feedback candidates
- retry task

Must be retry-safe/idempotent by analysis version.

## 6. FeedbackService

### `getFeedback(sessionId)`
Returns ranked top feedback and retry prompt.

### `rateFeedback(feedbackItemId, rating)`
Ratings:
- helpful
- not_helpful
- not_an_error

A `not_an_error` rating should mark associated evidence as disputed for aggregation purposes.

## 7. RetryService

### `submitRetry(sessionId, utterance)`
Evaluates whether target language/skill was successfully produced with current support level and emits LearningEvidence.

## 8. LearnerStateService

### `applyLearningEvidence(evidenceBatch)`
Updates SkillState/VocabularyState/ErrorPattern deterministically according to versioned learning rules — the formulas and thresholds in `docs/13-learning-rules.md` §3–§5. Runs in one audited transaction and is idempotent by analysis version.

### `getLearningContext(userId, scenarioDefinition)`
Returns only relevant learner state needed for personalization.

## 9. ReviewService

### `getDueReview(userId, now)`
Returns bounded review set.

### `recordReviewResult(reviewItemId, result)`
Emits evidence and reschedules/retire item.

## 10. ProgressService

### `getProgressSummary(userId, period)`
Returns:
- meaningful speaking minutes;
- speaking days;
- skill trends;
- recurring errors;
- active vocabulary production;
- scenario-domain progress.

## 11. NotificationService

### `scheduleDailyMissionNotification(userId, missionId)`
Uses learner timezone/window and notification settings.

Requirements:
- at most one default daily proactive notification;
- idempotent scheduling;
- deep link to exact mission;
- cancel/reschedule when preference changes.

## 12. Provider interfaces

- ConversationModelProvider
- PedagogyAnalysisProvider
- SpeechRecognitionProvider
- SpeechSynthesisProvider
- RealtimeVoiceProvider
- PushProvider

Provider errors must map to normalized domain errors so UI behavior is consistent.
