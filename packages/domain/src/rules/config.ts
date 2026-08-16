/**
 * Frozen learning-rules configuration, `learningRulesVersion = 1`.
 *
 * Every constant in `docs/13-learning-rules.md` lives here and nowhere else.
 * Application code must read these values rather than inlining literals, so a
 * rule change is one reviewable version bump and every persisted row can say
 * which version produced it (docs/13 §0 rules 1–3).
 */

import type {
  CefrLevel,
  CommunicationImpact,
  DifficultyMode,
  ErrorCategory,
  LearningEvidenceKind,
  PriorityLevel,
  VocabularyStage,
} from "../types.js";

export const LEARNING_RULES_VERSION = 1;

/** Recursively freezes an object literal so shared constants cannot be mutated. */
function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== "object" || Object.isFrozen(value))
    return value;
  for (const nested of Object.values(value as Record<string, unknown>))
    deepFreeze(nested);
  return Object.freeze(value);
}

const config = {
  version: LEARNING_RULES_VERSION,

  /** docs/13 §3.2 — provisional baseline evidence and launch-graph seeding. */
  baseline: {
    sufficientSpeechSeconds: 60,
    sufficientConfidence: 0.2,
    insufficientConfidence: 0.1,
  },

  /** docs/11 §12 — the default Progress summary window. */
  progress: { summaryPeriodDays: 7 },

  /** Shared priority→score table used by review queue and recommendation scoring. */
  priorityScores: { high: 1, medium: 0.6, low: 0.3 } satisfies Record<
    PriorityLevel,
    number
  >,

  /** docs/13 §2 — meaningful spoken turn. */
  utterance: {
    noiseMaxSpeechMs: 400,
    minimalMinSpeechMs: 400,
    meaningfulMinSpeechMs: 1200,
    meaningfulMinContentTokens: 3,
    substantiveMinSpeechMs: 4000,
    substantiveMinContentTokens: 12,
    perUtteranceCapMs: 90_000,
    unreliableAsrConfidenceBelow: 0.45,
    noiseUtterancesBeforeQualitySignal: 6,
    minimalEvidenceWeightFactor: 0.5,
    /** Standalone tokens stripped before counting content tokens. */
    fillerOnlyTokens: [
      "äh",
      "ähm",
      "ah",
      "hm",
      "hmm",
      "mhm",
      "ja",
      "okay",
      "ok",
      "genau",
      "also",
    ],
    /** `substantive` utterances are additional evidence for this skill. */
    longAnswerSkillKey: "fluency.longer_answer",
  },

  /** docs/13 §3 — mastery model. */
  mastery: {
    masteryMin: 0.02,
    masteryMax: 0.98,
    confidenceMin: 0,
    confidenceMax: 0.95,
    alphaBase: 0.1,
    alphaConfidenceSpan: 0.3,
    confidenceGainPerEvidence: 0.12,
    dependentEvidenceFactor: 0.4,
    independenceTurnGap: 3,
    decayIntervalDays: 14,
    decayFactor: 0.9,
    decayConfidenceFloor: 0.15,
    trendWindowDays: 14,
    trendDelta: 0.05,
    displayMinConfidence: 0.4,
    displayMinEvidenceCount: 3,
    seed: {
      aboveBand: { mastery: 0.65, confidence: 0.2 },
      insideBand: { mastery: 0.45, confidence: 0.2 },
      belowBand: { mastery: 0.25, confidence: 0.15 },
    },
    /** Base signed weights; hinted successes and spoken errors resolve separately. */
    evidenceWeights: {
      spoken_unassisted_success: 1,
      spoken_hinted_success: 0.6,
      spoken_error: -0.8,
      self_correction: 0.5,
      recognition_success: 0.15,
      task_success: 0.4,
    } satisfies Record<LearningEvidenceKind, number>,
    hintedSuccessWeights: { 1: 0.6, 2: 0.35, 3: 0.15 },
    spokenErrorWeights: {
      highConfidence: -0.8,
      mediumConfidence: -0.3,
      lowConfidence: 0,
    },
    spokenErrorHighConfidenceFrom: 0.7,
    spokenErrorMediumConfidenceFrom: 0.5,
    modalityFactors: { speech: 1, text: 0.5 },
    difficultyFactors: { easy: 0.85, standard: 1, hard: 1.15 } satisfies Record<
      DifficultyMode,
      number
    >,
    effectiveEvidenceMin: -1,
    effectiveEvidenceMax: 1,
    bandThresholds: { developing: 0.35, mostlyReliable: 0.6, reliable: 0.8 },
  },

  /** docs/13 §4 — vocabulary staging. */
  vocabulary: {
    recalledMaxHintLevel: 2,
    producedMaxHintLevel: 1,
    reliableMinUnassistedSuccesses: 2,
    reliableMinDistinctSessions: 2,
    reliableMinDaysApart: 3,
    demotionConsecutiveFailures: 2,
    /**
     * Typed, not widened to `string`: an untyped literal here would need an
     * `as VocabularyStage` cast at the use site, and a typo would then survive
     * compilation, make `indexOf` return -1, and drop the demotion floor to
     * `unknown` — silently wiping a learner's vocabulary progress.
     */
    demotionFloorStage: "understood" as VocabularyStage,
    hintDependencyDivisor: 3,
  },

  /** docs/13 §5 — error patterns. */
  errorPatterns: {
    qualifyingMinConfidence: 0.7,
    // Widened rather than `satisfies`: these are membership-test lists, and a
    // literal tuple type would reject `.includes(someErrorCategory)`.
    nonQualifyingCategories: [
      "comprehension.breakdown",
    ] as readonly ErrorCategory[],
    localizedPronunciationMinConfidence: 0.8,
    localizedPronunciationCategories: [
      "pronunciation.segmental",
      "pronunciation.stress_or_prosody",
    ] as readonly ErrorCategory[],
    pronunciationFallbackCategory:
      "pronunciation.comprehensibility" as ErrorCategory,
    activationMinOccurrences: 2,
    activationMinDistinctSessions: 2,
    activationWindowDays: 30,
    improvingMinSuccesses: 2,
    improvingQuietDays: 7,
    resolvedMinSuccesses: 2,
    resolvedMinDistinctSessions: 2,
    resolvedQuietDays: 21,
    highPriorityMinOccurrences: 3,
    lowPriorityMeanConfidenceBelow: 0.8,
    stalePriorityDays: 60,
    normalizedKeyMaxLength: 120,
    disputeSuppressionRatio: 0.5,
  },

  /** docs/13 §7 — review scheduling. */
  review: {
    intervalDays: [0, 1, 3, 7, 14, 30],
    jitterRatio: 0.2,
    hintedIntervalFactor: 0.6,
    failureIndexDrop: 2,
    failureDueInDays: 1,
    retireAfterConsecutiveSuccesses: 2,
    dailyQueueLimit: 12,
    queueWeights: {
      overdueRatio: 0.35,
      weaknessPriority: 0.25,
      goalRelevance: 0.2,
      hintDependency: 0.1,
      crossScenarioUtility: 0.1,
    },
  },

  /** docs/13 §8 — recommendation scoring. */
  recommendation: {
    weights: {
      positive: {
        goalRelevance: 0.3,
        dueTargetCoverage: 0.25,
        weaknessPriority: 0.2,
        productionNeed: 0.1,
        novelty: 0.1,
      },
      penalties: {
        repetitionPenalty: 0.15,
        difficultyMismatch: 0.2,
        durationMismatch: 0.1,
      },
    },
    goalRelevanceScores: { exact: 1, adjacent: 0.5, unrelated: 0 },
    dueTargetSampleSize: 5,
    productionNeedSuccessTarget: 10,
    productionNeedWindowDays: 7,
    noveltyScores: { never: 1, once: 0.5, repeated: 0 },
    repetitionPenaltyWithinSessions: 3,
    repetitionPenaltyWithinSessionsWeak: 7,
    repetitionPenaltyScores: { recent: 1, older: 0.5, none: 0 },
    difficultyMismatchDivisor: 2,
    whyThisTermCount: 2,
    /**
     * CEFR bands as an ordered index for difficulty comparison. Widened for the
     * same reason as the error-category lists: `indexOf(someCefrLevel)` must
     * accept any band, including `unknown`, which returns -1.
     */
    cefrBandOrder: ["A1", "A2", "B1", "B2", "C1", "C2"] as readonly CefrLevel[],
  },

  /** docs/13 §9 — Daily Mission selection. */
  mission: {
    resumeWindowHours: 48,
    longInactivityDays: 8,
    shortInactivityMinDays: 3,
    shortInactivityMaxDays: 7,
    reviewQueueTriggerCount: 5,
    recentSessionWindowHours: 48,
    minDurationMinutes: 5,
    maxDurationMinutes: 10,
    dismissalsBeforeShortening: 2,
    shortenedDurationFloorMinutes: 2,
    reviewFollowUpSpeakingMinutes: 2,
  },

  /** docs/13 §10 — feedback selection. */
  feedback: {
    maxItems: 3,
    maxItemsMicroSpeaking: 1,
    suppressBelowConfidence: 0.6,
    nagSuppressionSessions: 2,
    recurrenceCap: 4,
    weights: {
      communicationImpact: 0.35,
      recurrence: 0.25,
      targetAlignment: 0.2,
      correctionConfidence: 0.2,
    },
    communicationImpactScores: {
      blocked: 1,
      hindered: 0.6,
      cosmetic: 0.2,
    } satisfies Record<CommunicationImpact, number>,
  },
};

export const learningRulesV1 = deepFreeze(config);

export type LearningRules = typeof learningRulesV1;
