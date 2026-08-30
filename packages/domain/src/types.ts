/**
 * Phase-1 domain types.
 *
 * Rules for this file:
 * - No vendor SDK types, no provider event shapes, no HTTP or database types.
 * - Content is referenced by stable key; user-scoped rows by ID
 *   (decision backlog §0.6).
 * - Every derived record carries provenance and the rule/prompt versions that
 *   produced it (docs/03-learner-memory.md §8, docs/13-learning-rules.md).
 * - Timestamps are RFC 3339 UTC strings; local dates are `YYYY-MM-DD` paired
 *   with an IANA timezone.
 */

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

export type CefrLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2' | 'unknown';
export type CorrectionMode = 'light' | 'balanced' | 'intensive';
export type InputModality = 'speech' | 'text';
export type DifficultyMode = 'easy' | 'standard' | 'hard';
export type VoiceMode = 'realtime' | 'push_to_talk';
export type HintLevel = 0 | 1 | 2 | 3;
/** BCP 47 language tag used for coaching explanations and localized UI copy. */
export type LearnerLanguage = string;
export type LocalizedText = Record<string, string>;

/** RFC 3339 UTC instant. */
export type Timestamp = string;
/** `YYYY-MM-DD` in the learner's timezone. */
export type LocalDate = string;
/** IANA timezone identifier, e.g. `Europe/Berlin`. */
export type TimeZone = string;

export type SkillKey = string;
export type ExpressionKey = string;
export type ScenarioKey = string;

/** Attached to every AI-derived or rule-derived record. */
export interface Provenance {
  learningRulesVersion: number;
  scenarioSessionId?: string;
  sessionAnalysisId?: string;
  sourceMessageId?: string;
  promptVersion?: string;
  modelId?: string;
  createdAt: Timestamp;
}

// ---------------------------------------------------------------------------
// Learner profile, goals, preferences
// ---------------------------------------------------------------------------

export type NotificationWindowKind = 'morning' | 'lunch' | 'evening' | 'custom' | 'none';

/** Hours of raw-audio retention. 24 is the FR-15 default; >24 needs consent. */
export type AudioRetentionHours = 0 | 24 | 168 | 720;

export interface LearnerProfile {
  userId: string;
  learnerLanguage: LearnerLanguage;
  selfReportedCefr: CefrLevel;
  estimatedCefr: CefrLevel;
  estimatedCefrConfidence: number;
  correctionMode: CorrectionMode;
  preferredSessionMinutes: number;
  timezone: TimeZone;
  windowKind: NotificationWindowKind;
  customLocalTime?: string; // HH:mm
  quietHoursStart: string; // HH:mm
  quietHoursEnd: string; // HH:mm
  dailyNotificationsEnabled: boolean;
  notificationConsentAt?: Timestamp;
  consecutiveNotificationIgnores: number;
  analyticsConsent: boolean;
  audioRetentionHours: AudioRetentionHours;
  audioRetentionConsentAt?: Timestamp;
  ageConfirmedAdult: boolean;
  updatedAt: Timestamp;
}

export interface LearningGoal {
  id: string;
  userId: string;
  goalKey: string;
  domain?: string;
  priority: number;
  status: 'active' | 'paused' | 'achieved' | 'dropped';
}

// ---------------------------------------------------------------------------
// Curated content
// ---------------------------------------------------------------------------

export type SkillCategory =
  | 'grammar'
  | 'communication'
  | 'vocabulary'
  | 'pronunciation'
  | 'domain'
  | 'fluency';

export interface SkillDefinition {
  id: string;
  key: SkillKey;
  parentId?: string;
  category: SkillCategory;
  nameDe: string;
  localizedNames: LocalizedText;
  cefrMin?: CefrLevel;
  cefrMax?: CefrLevel;
  description?: string;
  crossScenarioUtility: number;
}

export type VocabularyItemType =
  | 'word'
  | 'expression'
  | 'collocation'
  | 'sentence_frame'
  | 'discourse_marker';

export interface VocabularyItem {
  id: string;
  key: ExpressionKey;
  lemma: string;
  normalizedKey: string;
  itemType: VocabularyItemType;
  cefrLevel?: CefrLevel;
  localizedGlosses: LocalizedText;
  domains: string[];
}

export type ObjectiveCheckType = 'learner_produced' | 'tutor_provided' | 'either';
export type ObjectiveMatcherKind = 'lexical_any' | 'lexical_all' | 'lexical_regex' | 'semantic';

export interface ObjectiveMatcher {
  kind: ObjectiveMatcherKind;
  /** Required for lexical matchers. */
  patterns?: string[];
  /** Required for semantic matchers; resolved by post-session analysis. */
  description?: string;
}

export interface ObjectiveCheck {
  checkKey: string;
  type: ObjectiveCheckType;
  matcher: ObjectiveMatcher;
}

export interface ScenarioObjective {
  key: string;
  required: boolean;
  description: string;
  localizedText: LocalizedText;
  checks: ObjectiveCheck[];
}

export interface ScenarioCompletionConditions {
  minMeaningfulSpokenTurns: number;
  requiredObjectiveKeys: string[];
  maxDurationSeconds: number;
  tutorMayCloseScene: boolean;
}

export interface ScenarioDefinition {
  id: string;
  scenarioKey: ScenarioKey;
  version: number;
  schemaVersion: number;
  contentHash: string;
  titleDe: string;
  localizedTitles: LocalizedText;
  domain: string;
  cefrMin: CefrLevel;
  cefrMax: CefrLevel;
  estimatedMinutes: number;
  learnerRole: string;
  tutorRole: string;
  setting: string;
  objectives: ScenarioObjective[];
  successCriteria: string[];
  minMeaningfulSpokenTurns: number;
  completionConditions: ScenarioCompletionConditions;
  targetSkillKeys: SkillKey[];
  targetExpressionKeys: ExpressionKey[];
  feedbackFocusHints: SkillKey[];
  allowedHints: { maxLevel: HintLevel; perTurnLimit: number };
  difficultyControls: Record<DifficultyMode, string>;
  openingDe: string;
  isActive: boolean;
}

// ---------------------------------------------------------------------------
// Learner state
// ---------------------------------------------------------------------------

export type MasteryTrend = 'improving' | 'stable' | 'declining' | 'unknown';

/** User-facing band. Raw mastery and confidence are never rendered. */
export type MasteryBand = 'needs_practice' | 'developing' | 'mostly_reliable' | 'reliable';

export interface SkillState {
  userId: string;
  skillId: string;
  mastery: number; // 0.02..0.98 internal
  estimateConfidence: number; // 0..0.95
  evidenceCount: number;
  trend: MasteryTrend;
  lastPracticedAt?: Timestamp;
  lastUnassistedSpokenSuccessAt?: Timestamp;
  nextReviewAt?: Timestamp;
  learningRulesVersion: number;
  updatedAt: Timestamp;
}

export interface SkillStateSnapshot {
  userId: string;
  skillId: string;
  snapshotDate: LocalDate;
  mastery: number;
  estimateConfidence: number;
}

export type VocabularyStage =
  | 'unknown'
  | 'recognized'
  | 'understood'
  | 'recalled'
  | 'produced'
  | 'reliable';

export interface VocabularyState {
  userId: string;
  vocabularyItemId: string;
  stage: VocabularyStage;
  seenCount: number;
  recallSuccessCount: number;
  spokenProductionSuccessCount: number;
  spokenProductionFailureCount: number;
  consecutiveSpokenFailures: number;
  currentHintDependencyLevel?: HintLevel;
  lastSeenAt?: Timestamp;
  lastProducedAt?: Timestamp;
  nextReviewAt?: Timestamp;
  learningRulesVersion: number;
}

// ---------------------------------------------------------------------------
// Errors and evidence
// ---------------------------------------------------------------------------

/**
 * Closed vocabulary. Free-text categories make `normalizedKey` unaggregatable.
 * Full table with Chinese-L1 transfer notes: docs/13-learning-rules.md §1.
 */
export type ErrorCategory =
  | 'case.nominative_accusative'
  | 'case.dative'
  | 'case.genitive'
  | 'case.after_preposition'
  | 'preposition.choice'
  | 'preposition.verb_collocation'
  | 'word_order.main_clause_v2'
  | 'word_order.subordinate_verb_final'
  | 'word_order.verb_bracket'
  | 'word_order.time_manner_place'
  | 'verb.conjugation'
  | 'verb.tense_choice'
  | 'verb.aux_haben_sein'
  | 'verb.reflexive'
  | 'verb.modal_usage'
  | 'article.gender'
  | 'article.missing_or_extra'
  | 'noun.plural'
  | 'adjective.ending'
  | 'pronoun.reference'
  | 'negation.form_or_position'
  | 'lexis.word_choice'
  | 'lexis.false_friend'
  | 'lexis.register'
  | 'pragmatics.politeness'
  | 'pragmatics.directness'
  | 'discourse.cohesion'
  | 'fluency.fragmentation'
  | 'comprehension.breakdown'
  | 'pronunciation.comprehensibility'
  | 'pronunciation.segmental'
  | 'pronunciation.stress_or_prosody';

export type ErrorPatternStatus = 'candidate' | 'active' | 'improving' | 'resolved';
export type PriorityLevel = 'low' | 'medium' | 'high';

export interface ErrorOccurrence {
  id: string;
  userId: string;
  scenarioSessionId: string;
  sessionAnalysisId?: string;
  sourceMessageId?: string;
  skillId?: string;
  category: ErrorCategory;
  normalizedKey: string;
  originalText: string;
  correctedText: string;
  confidence: number;
  blockedCommunication: boolean;
  localizationConfidence?: number;
  disputed: boolean;
  provenance: Provenance;
}

export interface ErrorPattern {
  id: string;
  userId: string;
  normalizedKey: string;
  category: ErrorCategory;
  skillId?: string;
  status: ErrorPatternStatus;
  occurrenceCount: number;
  distinctSessionCount: number;
  disputedCount: number;
  recentSuccessCount: number;
  meanConfidence?: number;
  priority: PriorityLevel;
  exampleCorrectedText?: string;
  firstOccurredAt: Timestamp;
  lastOccurredAt: Timestamp;
  lastSuccessAt?: Timestamp;
  suppressed: boolean;
  learningRulesVersion: number;
}

export type LearningEvidenceKind =
  | 'spoken_unassisted_success'
  | 'spoken_hinted_success'
  | 'spoken_error'
  | 'self_correction'
  | 'recognition_success'
  | 'task_success';

export interface LearningEvidence {
  id: string;
  userId: string;
  scenarioSessionId: string;
  sessionAnalysisId?: string;
  sourceMessageId?: string;
  errorOccurrenceId?: string;
  skillId?: string;
  vocabularyItemId?: string;
  kind: LearningEvidenceKind;
  hintLevel?: HintLevel;
  /** Table weight before quality/modality/difficulty scaling. */
  rawWeight: number;
  /** Signed value actually applied to mastery (docs/13 §3.4). */
  effectiveWeight: number;
  modality: InputModality;
  confidence: number;
  disputed: boolean;
  provenance: Provenance;
}

// ---------------------------------------------------------------------------
// Sessions and conversation
// ---------------------------------------------------------------------------

export type ScenarioSessionState =
  | 'created'
  | 'briefed'
  | 'roleplay_active'
  | 'roleplay_complete'
  | 'analysis_pending'
  | 'feedback_ready'
  | 'retry_active'
  | 'completed'
  | 'abandoned'
  | 'failed_technical'
  | 'analysis_failed';

export type TaskSuccess = 'full' | 'partial' | 'not_achieved' | 'unknown';
export type UsageReportState = 'ok' | 'suspect_unreported' | 'reconciled';

export interface ScenarioSession {
  id: string;
  userId: string;
  scenarioDefinitionId: string;
  scenarioVersion: number;
  state: ScenarioSessionState;
  difficultyMode: DifficultyMode;
  personalizedTargetSkillIds: string[];
  wovenReviewItemIds: string[];
  meaningfulSpokenTurns: number;
  learnerSpeakingSeconds: number;
  tutorSpeakingSeconds: number;
  clientSessionTargetSeconds?: number;
  taskSuccess: TaskSuccess;
  objectivesMetCount: number;
  voiceMode: VoiceMode;
  usageReportState: UsageReportState;
  completionReason?: string;
  learningRulesVersion: number;
  startedAt?: Timestamp;
  completedAt?: Timestamp;
}

export interface ScenarioObjectiveCheckState {
  id: string;
  scenarioSessionId: string;
  userId: string;
  objectiveKey: string;
  checkKey: string;
  matcherKind: ObjectiveMatcherKind;
  required: boolean;
  satisfied: boolean;
  satisfiedBy?: 'deterministic' | 'analysis';
  sourceMessageId?: string;
  satisfiedAt?: Timestamp;
}

export type MessageRole = 'learner' | 'tutor' | 'system';

/** Classification from docs/13-learning-rules.md §2.2. The function runs server-side; input trust is explicit. */
export type UtteranceClass = 'noise' | 'minimal' | 'meaningful' | 'substantive';

export type UtteranceSourceTrust = 'client_relayed' | 'provider_attested' | 'server_observed';

export interface Conversation {
  id: string;
  userId: string;
  scenarioSessionId?: string;
  kind: 'roleplay' | 'baseline' | 'retry' | 'review';
}

export interface Message {
  id: string;
  conversationId: string;
  userId: string;
  role: MessageRole;
  modality: InputModality;
  utteranceClass?: UtteranceClass;
  transcript?: string;
  contentTokenCount?: number;
  speechMs?: number;
  asrConfidence?: number;
  sourceTrust: UtteranceSourceTrust;
  sequenceNo: number;
  isRetryAttempt: boolean;
  createdAt: Timestamp;
}

/**
 * Provider-neutral utterance handed to the domain. Adapters translate vendor
 * events into this; no vendor event type may cross this boundary.
 */
export interface NormalizedUtterance {
  role: MessageRole;
  modality: InputModality;
  transcript: string;
  speechMs: number;
  asrConfidence?: number;
  isFinal: boolean;
  overlappedTutorAudioMs?: number;
  occurredAt: Timestamp;
  sourceTrust: UtteranceSourceTrust;
}

export interface HintEvent {
  id: string;
  userId: string;
  scenarioSessionId: string;
  level: 1 | 2 | 3;
  turnIndex: number;
  targetSkillId?: string;
  createdAt: Timestamp;
}

// ---------------------------------------------------------------------------
// Analysis, feedback, retry
// ---------------------------------------------------------------------------

export type Comprehensibility = 'clear' | 'mostly_clear' | 'effortful' | 'often_unclear';
export type AudioQuality = 'ok' | 'noisy' | 'unknown';
export type CommunicationImpact = 'blocked' | 'hindered' | 'cosmetic';
export type FeedbackRating = 'helpful' | 'not_helpful' | 'not_an_error';

export interface SessionAnalysisRecord {
  id: string;
  scenarioSessionId: string;
  userId: string;
  /** `{promptVersion}:{outputSchemaVersion}:{learningRulesVersion}`. */
  analysisVersion: string;
  promptKey: string;
  promptVersion: string;
  modelId: string;
  outputSchemaVersion: number;
  learningRulesVersion: number;
  taskSuccess: TaskSuccess;
  comprehensibility?: Comprehensibility;
  audioQualityObserved?: AudioQuality;
  overallConfidence?: number;
  appliedAt: Timestamp;
}

export interface FeedbackItem {
  id: string;
  userId: string;
  scenarioSessionId: string;
  sessionAnalysisId?: string;
  errorOccurrenceId?: string;
  rank: 1 | 2 | 3;
  category: ErrorCategory;
  title: string;
  explanation?: string;
  originalText?: string;
  correctedText?: string;
  naturalAlternative?: string;
  communicationImpact: CommunicationImpact;
  confidence?: number;
  userRating?: FeedbackRating;
  ratedAt?: Timestamp;
}

export interface RetryTask {
  targetSkillKey?: SkillKey;
  targetExpressionKey?: ExpressionKey;
  prompt: string;
  expectedElementsDe: string[];
}

export interface RetryOutcome {
  scenarioSessionId: string;
  producedTarget: boolean;
  hintLevelUsed: HintLevel;
  correctness: 'correct' | 'minor_deviation' | 'incorrect';
  matchedElements: string[];
  shortFeedbackZh: string;
  confidence: number;
}

// ---------------------------------------------------------------------------
// Review, missions, progress
// ---------------------------------------------------------------------------

export type ReviewType =
  | 'correction_rebuild'
  | 'grammar_form'
  | 'recall_from_intent'
  | 'spoken_production'
  | 'mini_roleplay'
  | 'listen_and_respond';

export type ReviewItemStatus = 'due' | 'scheduled' | 'completed' | 'retired';
export type ReviewSourceType = 'error_pattern' | 'vocabulary_item' | 'skill' | 'retry_target';

/** Index into the `[0, 1, 3, 7, 14, 30]` day ladder (docs/13 §7.2). */
export type ReviewIntervalIndex = 0 | 1 | 2 | 3 | 4 | 5;

export interface ReviewItem {
  id: string;
  userId: string;
  sourceType: ReviewSourceType;
  sourceId?: string;
  reviewType: ReviewType;
  skillId?: string;
  vocabularyItemId?: string;
  payload: Record<string, unknown>;
  intervalIndex: ReviewIntervalIndex;
  dueAt: Timestamp;
  status: ReviewItemStatus;
  consecutiveUnassistedSuccesses: number;
  attemptCount: number;
  originScenarioSessionId?: string;
  learningRulesVersion: number;
}

export interface ReviewResult {
  reviewItemId: string;
  outcome: 'unassisted_success' | 'hinted_success' | 'failure';
  hintLevelUsed: HintLevel;
  modality: InputModality;
}

export type DailyMissionType = 'scenario' | 'review' | 'micro_speaking' | 'resume';
export type DailyMissionStatus = 'planned' | 'opened' | 'started' | 'completed' | 'dismissed';

/** The docs/13 §9 policy branch that produced the mission. Kept for analytics. */
export type MissionSelectionRule =
  | 'resume_incomplete'
  | 'long_inactivity_restart'
  | 'short_inactivity_familiar'
  | 'review_then_speak'
  | 'failed_retry_followup'
  | 'top_ranked_scenario';

export interface DailyMission {
  id: string;
  userId: string;
  localDate: LocalDate;
  type: DailyMissionType;
  targetKind: 'scenario' | 'review_set' | 'skill' | 'session';
  targetId?: string;
  targetKey?: string;
  /** Template keys plus params; never free model prose (docs/13 §8.1). */
  reasonTemplateKeys: string[];
  reasonParams: Record<string, string>;
  selectionRule: MissionSelectionRule;
  estimatedMinutes: number;
  status: DailyMissionStatus;
  notificationSentAt?: Timestamp;
  openedAt?: Timestamp;
  startedAt?: Timestamp;
  completedAt?: Timestamp;
  scenarioSessionId?: string;
}

export interface Assessment {
  id: string;
  userId: string;
  assessmentType: 'baseline' | 'checkpoint';
  estimatedCefr: CefrLevel;
  bandConfidence?: number;
  dimensionBands: Partial<
    Record<'fluency' | 'grammar' | 'activeVocabulary' | 'comprehensibility' | 'pragmatics', MasteryBand>
  >;
  speechSeconds: number;
  evidenceSufficient: boolean;
  provisional: boolean;
  sourceScenarioSessionId?: string;
  promptVersion?: string;
  modelId?: string;
  createdAt: Timestamp;
}

export interface ProgressSummary {
  userId: string;
  periodStart: LocalDate;
  periodEnd: LocalDate;
  meaningfulSpeakingSeconds: number;
  speakingDays: number;
  completedSessions: number;
  improvingSkills: Array<{ skillKey: SkillKey; name: string; band: MasteryBand }>;
  focusAreas: Array<{ skillKey: SkillKey; name: string; priority: PriorityLevel }>;
  newlyProducedExpressions: number;
  domainCompetence: Array<{ domain: string; band: MasteryBand }>;
  /** Present only when the display gate in docs/13 §3.6 is satisfied. */
  estimatedCefrTrend?: { band: CefrLevel; direction: MasteryTrend };
}

// ---------------------------------------------------------------------------
// Audio lifecycle, AI audit, metering
// ---------------------------------------------------------------------------

export type AudioLifecycleState = 'active' | 'deletion_pending' | 'deleted' | 'deletion_failed';

export interface AudioAsset {
  id: string;
  userId: string;
  scenarioSessionId?: string;
  messageId?: string;
  bucket: string;
  objectKey: string;
  source: 'learner_capture' | 'tutor_render' | 'derivative';
  byteSize?: number;
  durationMs?: number;
  retentionPolicySnapshot: { audioRetentionHours: AudioRetentionHours; decidedAt: Timestamp };
  deletionDueAt: Timestamp;
  lifecycleState: AudioLifecycleState;
  deletionAttempts: number;
  lastDeletionAttemptAt?: Timestamp;
  lastDeletionError?: string;
  deletedAt?: Timestamp;
  createdAt: Timestamp;
}

export type AiExecutionStatus =
  | 'succeeded'
  | 'invalid_output'
  | 'provider_error'
  | 'timeout'
  | 'quarantined';

export interface AiExecution {
  id: string;
  userId?: string;
  scenarioSessionId?: string;
  promptKey: string;
  promptVersion: string;
  modelId: string;
  outputSchemaName?: string;
  outputSchemaVersion?: number;
  learningRulesVersion?: number;
  status: AiExecutionStatus;
  latencyMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  audioInputSeconds?: number;
  audioOutputSeconds?: number;
  providerErrorCode?: string;
  idempotencyKey?: string;
  createdAt: Timestamp;
}

export type QuarantineReason =
  | 'schema_invalid'
  | 'unknown_reference'
  | 'ungrounded'
  | 'low_confidence'
  | 'privacy_violation'
  | 'policy_violation';

export interface QuarantinedAiOutput {
  id: string;
  userId?: string;
  scenarioSessionId?: string;
  aiExecutionId?: string;
  itemKind: string;
  reason: QuarantineReason;
  payload: unknown;
  createdAt: Timestamp;
  purgeAfter: Timestamp;
}

export type EntitlementTier = 'free' | 'pro' | 'comp';

export interface Entitlement {
  userId: string;
  tier: EntitlementTier;
  source: 'default' | 'app_store' | 'play_store' | 'promo' | 'admin';
  storeTransactionId?: string;
  windowKind: 'rolling_7d' | 'billing_month';
  currentPeriodStart: Timestamp;
  currentPeriodEnd?: Timestamp;
  speakingSecondsSoftLimit?: number;
  sessionLimit: number;
  status: 'active' | 'grace' | 'expired' | 'revoked';
  reconciliationFlagged: boolean;
  flaggedReason?: string;
}

export interface UsageLedgerEntry {
  id: string;
  userId: string;
  scenarioSessionId?: string;
  source: 'settlement' | 'reconciliation' | 'adjustment';
  learnerSpeakingSeconds: number;
  tutorSpeakingSeconds: number;
  billableAudioSeconds: number;
  clientSessionTargetSeconds?: number;
  windowStart: Timestamp;
  windowEnd: Timestamp;
  note?: string;
  createdAt: Timestamp;
}

export interface EntitlementCheck {
  allowed: boolean;
  estimatedRemainingSpeakingSeconds?: number;
  remainingSessions: number;
  /** Client UX target only; not a hostile-client enforcement boundary. */
  clientSessionTargetSeconds: number;
  blockedReason?: 'no_sessions' | 'active_session' | 'flagged' | 'rate_limited';
  windowResetsAt: Timestamp;
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

export interface PushToken {
  id: string;
  userId: string;
  token: string;
  platform: 'ios' | 'android';
  lastSeenAt: Timestamp;
  invalidatedAt?: Timestamp;
}

export interface NotificationSend {
  id: string;
  userId: string;
  localDate: LocalDate;
  kind: 'daily_mission' | 'transactional';
  dailyMissionId?: string;
  templateKey?: string;
  templateParams: Record<string, string>;
  scheduledFor: Timestamp;
  sentAt?: Timestamp;
  deliveryStatus: 'pending' | 'sent' | 'failed' | 'skipped';
  failureReason?: string;
  openedAt?: Timestamp;
}

// ---------------------------------------------------------------------------
// Learning context handed to prompt assembly (docs/14 §2)
// ---------------------------------------------------------------------------

export interface LearningContext {
  scenario: Pick<
    ScenarioDefinition,
    | 'scenarioKey'
    | 'version'
    | 'titleDe'
    | 'domain'
    | 'setting'
    | 'learnerRole'
    | 'tutorRole'
    | 'objectives'
    | 'openingDe'
    | 'allowedHints'
    | 'feedbackFocusHints'
  > & { difficultyMode: DifficultyMode };
  learner: {
    learnerLanguage: LearnerLanguage;
    estimatedCefr: CefrLevel;
    preferredSessionMinutes: number;
    correctionMode: CorrectionMode;
  };
  targets: {
    /** Max 5. */
    targetSkills: Array<{ key: SkillKey; nameDe: string; band?: MasteryBand }>;
    /** Max 6. */
    targetExpressions: Array<{ key: ExpressionKey; lemma: string; stage: VocabularyStage }>;
    /** Max 3. */
    dueReviewTargets: Array<{ key: string; kind: ReviewType; lastResult?: string }>;
  };
  /** Max 3. */
  activePatterns: Array<{
    normalizedKey: string;
    category: ErrorCategory;
    exampleCorrectedForm?: string;
  }>;
  continuity: { lastScenarioKey?: ScenarioKey; sessionsThisWeek: number };
}

// ---------------------------------------------------------------------------
// Audit
// ---------------------------------------------------------------------------

export type LearnerStateMutationCause =
  | 'session_analysis'
  | 'retry_result'
  | 'review_result'
  | 'dispute'
  | 'decay_sweep'
  | 'baseline_assessment'
  | 'user_reset'
  | 'admin_correction';

export interface LearnerStateMutation {
  id: string;
  userId: string;
  entityTable: string;
  entityKey: string;
  operation: 'insert' | 'update' | 'status_change' | 'revert';
  beforeState?: unknown;
  afterState?: unknown;
  cause: LearnerStateMutationCause;
  provenance: Provenance;
}
