import { z } from "zod";
import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";

extendZodWithOpenApi(z);

const id = z.string().uuid();
const timestamp = z.iso.datetime({ offset: true });
const confidence = z.number().min(0).max(1);
const hintLevel = z.number().int().min(0).max(3);

export const ErrorCategorySchema = z
  .enum([
    "case.nominative_accusative",
    "case.dative",
    "case.genitive",
    "case.after_preposition",
    "preposition.choice",
    "preposition.verb_collocation",
    "word_order.main_clause_v2",
    "word_order.subordinate_verb_final",
    "word_order.verb_bracket",
    "word_order.time_manner_place",
    "verb.conjugation",
    "verb.tense_choice",
    "verb.aux_haben_sein",
    "verb.reflexive",
    "verb.modal_usage",
    "article.gender",
    "article.missing_or_extra",
    "noun.plural",
    "adjective.ending",
    "pronoun.reference",
    "negation.form_or_position",
    "lexis.word_choice",
    "lexis.false_friend",
    "lexis.register",
    "pragmatics.politeness",
    "pragmatics.directness",
    "discourse.cohesion",
    "fluency.fragmentation",
    "comprehension.breakdown",
    "pronunciation.comprehensibility",
    "pronunciation.segmental",
    "pronunciation.stress_or_prosody",
  ])
  .meta({ id: "ErrorCategory" });

export const LearningEvidenceKindSchema = z
  .enum([
    "spoken_unassisted_success",
    "spoken_hinted_success",
    "spoken_error",
    "self_correction",
    "recognition_success",
    "task_success",
  ])
  .meta({ id: "LearningEvidenceKind" });

export const ApiErrorSchema = z
  .object({
    error: z.object({
      code: z.string().regex(/^[a-z0-9_]+$/),
      message: z.string(),
      requestId: z.string(),
      details: z.record(z.string(), z.unknown()).optional(),
    }),
  })
  .meta({ id: "ApiError" });
export const CursorPageSchema = z
  .object({ nextCursor: z.string().min(1).nullable(), hasMore: z.boolean() })
  .meta({ id: "CursorPage" });
export const IdempotencyKeySchema = z
  .string()
  .min(8)
  .max(128)
  .regex(/^[A-Za-z0-9._:-]+$/)
  .meta({ id: "IdempotencyKey" });

export const NormalizedUtteranceSchema = z
  .object({
    role: z.enum(["learner", "tutor", "system"]),
    modality: z.enum(["speech", "text"]),
    transcript: z.string(),
    speechMs: z.number().int().nonnegative(),
    asrConfidence: confidence.optional(),
    isFinal: z.boolean(),
    overlappedTutorAudioMs: z.number().int().nonnegative().optional(),
    occurredAt: timestamp,
    sourceTrust: z.enum([
      "client_relayed",
      "provider_attested",
      "server_observed",
    ]),
  })
  .meta({ id: "NormalizedUtterance" });

export const RealtimeCallRequestSchema = z
  .object({ sdpOffer: z.string().min(1).max(200_000) })
  .meta({ id: "RealtimeCallRequest" });
export const RealtimeCallResponseSchema = z
  .object({
    callId: z.string().min(1),
    sdpAnswer: z.string().min(1),
    voiceMode: z.literal("realtime"),
  })
  .meta({ id: "RealtimeCallResponse" });
export const CreateScenarioSessionRequestSchema = z
  .object({
    scenarioKey: z.string().min(1),
    difficultyMode: z.enum(["easy", "standard", "hard"]).default("standard"),
  })
  .meta({ id: "CreateScenarioSessionRequest" });
export const ScenarioSessionResponseSchema = z
  .object({
    id,
    scenarioKey: z.string(),
    scenarioVersion: z.number().int().positive(),
    state: z.enum([
      "created",
      "briefed",
      "roleplay_active",
      "roleplay_complete",
      "analysis_pending",
      "feedback_ready",
      "retry_active",
      "completed",
      "abandoned",
      "failed_technical",
      "analysis_failed",
    ]),
    meaningfulSpokenTurns: z.number().int().nonnegative(),
    learningRulesVersion: z.number().int().positive(),
  })
  .meta({ id: "ScenarioSessionResponse" });

const strength = z.object({
  skillKey: z.string().nullable(),
  quoteDe: z.string().max(160),
  explanation: z.string(),
  sourceTurnIndex: z.number().int().nonnegative(),
});
const occurrence = z.object({
  category: ErrorCategorySchema,
  skillKey: z.string().nullable(),
  originalDe: z.string(),
  correctedDe: z.string(),
  sourceTurnIndex: z.number().int().nonnegative(),
  confidence,
  blockedCommunication: z.boolean(),
  // Strict provider JSON schemas represent optional fields as required+nullable.
  localizationConfidence: confidence.nullable().optional(),
});
const feedback = z.object({
  rank: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  category: ErrorCategorySchema,
  title: z.string(),
  originalDe: z.string().nullable(),
  correctedDe: z.string().nullable(),
  explanation: z.string().max(240),
  naturalAlternativeDe: z.string().nullable(),
  relatedOccurrenceIndex: z.number().int().nonnegative().nullable(),
  communicationImpact: z.enum(["blocked", "hindered", "cosmetic"]),
  confidence,
});

export const SessionAnalysisSchema = z
  .object({
    schemaVersion: z.literal(1),
    taskSuccess: z.enum(["full", "partial", "not_achieved"]),
    satisfiedSemanticChecks: z.array(z.string()),
    strength,
    errorOccurrences: z.array(occurrence).max(5),
    feedbackItems: z.array(feedback).max(3),
    expressionCandidates: z
      .array(
        z.object({
          lemmaDe: z.string(),
          producedByLearner: z.boolean(),
          hintLevelUsed: hintLevel,
          sourceTurnIndex: z.number().int().nonnegative(),
          confidence,
        }),
      )
      .max(5),
    skillEvidence: z
      .array(
        z.object({
          skillKey: z.string(),
          kind: LearningEvidenceKindSchema,
          hintLevel,
          sourceTurnIndex: z.number().int().nonnegative(),
          confidence,
        }),
      )
      .max(12),
    retryTask: z.object({
      targetSkillKey: z.string().nullable(),
      targetExpressionKey: z.string().nullable(),
      prompt: z.string(),
      expectedElementsDe: z.array(z.string()).max(3),
    }),
    comprehensibility: z.enum([
      "clear",
      "mostly_clear",
      "effortful",
      "often_unclear",
    ]),
    audioQualityObserved: z.enum(["ok", "noisy", "unknown"]),
    overallConfidence: confidence,
    notes: z.string().nullable(),
  })
  .meta({ id: "SessionAnalysis" });

export const RetryAssessmentSchema = z
  .object({
    schemaVersion: z.literal(1),
    producedTarget: z.boolean(),
    hintLevelUsed: hintLevel,
    correctnessDe: z.enum(["correct", "minor_deviation", "incorrect"]),
    matchedElements: z.array(z.string()),
    shortFeedbackZh: z.string().max(120),
    confidence,
  })
  .meta({ id: "RetryAssessment" });
const masteryBand = z.enum([
  "needs_practice",
  "developing",
  "mostly_reliable",
  "reliable",
]);
export const BaselineAssessmentSchema = z
  .object({
    schemaVersion: z.literal(1),
    estimatedCefr: z.enum(["A1", "A2", "B1", "B2", "C1", "unknown"]),
    bandConfidence: confidence,
    dimensionBands: z.object({
      fluency: masteryBand,
      grammar: masteryBand,
      activeVocabulary: masteryBand,
      comprehensibility: masteryBand,
      pragmatics: masteryBand,
    }),
    observedErrorCandidates: z.array(
      z.object({
        category: ErrorCategorySchema,
        skillKey: z.string().nullable(),
        originalDe: z.string(),
        correctedDe: z.string(),
        confidence,
      }),
    ),
    producedExpressions: z.array(z.string()),
    speechSeconds: z.number().nonnegative(),
    evidenceSufficient: z.boolean(),
    confidence,
  })
  .meta({ id: "BaselineAssessment" });
export const ExpressionNormalizationSchema = z
  .object({
    schemaVersion: z.literal(1),
    normalizedKey: z.string().min(1),
    canonicalLemmaDe: z.string().min(1),
    matchedExisting: z.boolean(),
    confidence,
  })
  .meta({ id: "ExpressionNormalization" });
export const FeedbackRatingRequestSchema = z
  .object({ rating: z.enum(["helpful", "not_helpful", "not_an_error"]) })
  .meta({ id: "FeedbackRatingRequest" });
export const ReviewResultRequestSchema = z
  .object({
    outcome: z.enum(["unassisted_success", "hinted_success", "failure"]),
    hintLevelUsed: hintLevel,
    modality: z.enum(["speech", "text"]),
  })
  .meta({ id: "ReviewResultRequest" });

// ---------------------------------------------------------------------------
// Remaining docs/19 Phase D endpoints.
//
// Every endpoint the vertical slice exposes needs its request and response shape
// here, because Step 6 generates its contract tests from these schemas and must
// not author a second definition.
// ---------------------------------------------------------------------------

const cefrLevel = z.enum(["A1", "A2", "B1", "B2", "C1", "C2", "unknown"]);
const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u);
const masteryBandOnly = masteryBand;
// Deliberately validate the shape rather than enumerate languages. The app can
// add a locale without requiring an API or database migration.
const languageTag = z
  .string()
  .min(2)
  .max(35)
  .regex(/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u);

export const OnboardingRequestSchema = z
  .object({
    learnerLanguage: languageTag,
    selfReportedCefr: cefrLevel,
    goalKeys: z.array(z.string().min(1)).min(1).max(5),
    correctionMode: z.enum(["light", "balanced", "intensive"]),
    // docs/13 §9 clamps missions to 5–10 minutes; accept the wider authored
    // preference range but refuse values the product cannot honour.
    preferredSessionMinutes: z.number().int().min(2).max(60),
    timezone: z.string().min(3),
    windowKind: z
      .enum(["morning", "lunch", "evening", "custom", "none"])
      .default("none"),
    customLocalTime: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/u)
      .optional(),
  })
  .meta({ id: "OnboardingRequest" });

export const OnboardingResponseSchema = z
  .object({
    userId: id,
    estimatedCefr: cefrLevel,
    nextStep: z.enum(["baseline_speaking", "first_scenario"]),
  })
  .meta({ id: "OnboardingResponse" });

export const LearnerSettingsResponseSchema = z
  .object({
    goal: z.string().min(1),
    cefr: cefrLevel,
    learnerLanguage: languageTag,
    hasBaseline: z.boolean(),
  })
  .meta({ id: "LearnerSettingsResponse" });

export const BaselineSessionRequestSchema = z
  .object({ speechSeconds: z.number().nonnegative() })
  .meta({ id: "BaselineSessionRequest" });

export const DailyMissionResponseSchema = z
  .object({
    id,
    localDate,
    type: z.enum(["scenario", "review", "micro_speaking", "resume"]),
    selectionRule: z.enum([
      "resume_incomplete",
      "long_inactivity_restart",
      "short_inactivity_familiar",
      "review_then_speak",
      "failed_retry_followup",
      "top_ranked_scenario",
    ]),
    estimatedMinutes: z.number().int().min(2).max(30),
    minMeaningfulSpokenTurns: z.number().int().min(3),
    status: z.enum(["planned", "opened", "started", "completed", "dismissed"]),
    /** Template keys plus params; never free model prose (docs/13 §8.1). */
    reasonTemplateKeys: z.array(z.string().min(1)).max(2),
    reasonParams: z.record(z.string(), z.string()),
    targetKey: z.string().optional(),
  })
  .meta({ id: "DailyMissionResponse" });

export const ScenarioRecommendationsResponseSchema = z
  .object({
    items: z.array(
      z.object({
        scenarioKey: z.string().min(1),
        scenarioVersion: z.number().int().positive(),
        title: z.string(),
        domain: z.string(),
        estimatedMinutes: z.number().int().positive(),
        cefrMin: cefrLevel,
        cefrMax: cefrLevel,
        whyThisTemplateKeys: z.array(z.string().min(1)).max(2),
      }),
    ),
    nextCursor: z.string().min(1).nullable(),
    hasMore: z.boolean(),
  })
  .meta({ id: "ScenarioRecommendationsResponse" });

export const SessionCommandRequestSchema = z
  .object({
    command: z.enum([
      "brief",
      "start_roleplay",
      "complete_roleplay",
      "close_scene_at_duration_limit",
      "begin_analysis",
      "publish_feedback",
      "begin_retry",
      "complete",
      "abandon",
      "fail_technical",
    ]),
  })
  .meta({ id: "SessionCommandRequest" });

/**
 * Deliberately omits `utteranceClass`, `evidenceEligible`, and any turn count:
 * the server classifies finalized speech (docs/13 §2) and a client-asserted class
 * would let the caller manufacture Scenario completion.
 */
export const SubmitUtteranceRequestSchema = z
  .object({
    role: z.literal("learner"),
    modality: z.enum(["speech", "text"]),
    transcript: z.string().max(10_000),
    speechMs: z.number().int().nonnegative(),
    asrConfidence: confidence.optional(),
    overlappedTutorAudioMs: z.number().int().nonnegative().optional(),
    isFinal: z.literal(true),
    occurredAt: timestamp,
    // This is a public client route. Provider-attested/server-observed events
    // enter through internal adapters and must not be caller-asserted.
    sourceTrust: z.literal("client_relayed"),
  })
  .strip()
  .meta({ id: "SubmitUtteranceRequest" });

export const SubmitUtteranceResponseSchema = z
  .object({
    messageId: id,
    utteranceClass: z.enum(["noise", "minimal", "meaningful", "substantive"]),
    countsTowardTurnMinimum: z.boolean(),
    evidenceEligible: z.boolean(),
    meaningfulSpokenTurns: z.number().int().nonnegative(),
  })
  .meta({ id: "SubmitUtteranceResponse" });

/** Advisory only; never authoritative for metering (docs/15 §4.3). */
export const SessionUsageRequestSchema = z
  .object({
    learnerAudioSeconds: z.number().nonnegative(),
    tutorAudioSeconds: z.number().nonnegative(),
    turnCount: z.number().int().nonnegative(),
  })
  .meta({ id: "SessionUsageRequest" });

export const SessionFeedbackResponseSchema = z
  .object({
    sessionId: id,
    taskSuccess: z.enum(["full", "partial", "not_achieved", "unknown"]),
    strength: z.object({ title: z.string(), quoteDe: z.string().max(160) }),
    items: z
      .array(
        z.object({
          id,
          rank: z.union([z.literal(1), z.literal(2), z.literal(3)]),
          title: z.string(),
          explanation: z.string().max(240).nullable(),
          originalDe: z.string().nullable(),
          correctedDe: z.string().nullable(),
          naturalAlternativeDe: z.string().nullable(),
          userRating: z
            .enum(["helpful", "not_helpful", "not_an_error"])
            .nullable()
            .optional(),
        }),
      )
      .max(3),
    retryTask: z.object({
      prompt: z.string(),
      expectedElementsDe: z.array(z.string()).max(3),
    }),
  })
  .meta({ id: "SessionFeedbackResponse" });

export const RetryAttemptRequestSchema = z
  .object({
    utterance: SubmitUtteranceRequestSchema.extend({
      modality: z.literal("speech"),
      transcript: z.string().min(1).max(10_000),
      speechMs: z.number().int().positive(),
    }),
  })
  .meta({ id: "RetryAttemptRequest" });

export const DueReviewResponseSchema = z
  .object({
    items: z
      .array(
        z.object({
          id,
          reviewType: z.enum([
            "correction_rebuild",
            "grammar_form",
            "recall_from_intent",
            "spoken_production",
            "mini_roleplay",
            "listen_and_respond",
          ]),
          dueAt: timestamp,
          payload: z.record(z.string(), z.unknown()),
        }),
      )
      // docs/13 §7.3 caps the surfaced queue; the API must not leak a backlog.
      .max(12),
    nextCursor: z.string().min(1).nullable(),
    hasMore: z.boolean(),
  })
  .meta({ id: "DueReviewResponse" });

/**
 * Bands and counts only. Raw mastery and estimate confidence are internal
 * (docs/13 §3.6) and must never reach a client payload.
 */
export const ProgressSummaryResponseSchema = z
  .object({
    periodStart: localDate,
    periodEnd: localDate,
    meaningfulSpeakingSeconds: z.number().nonnegative(),
    speakingDays: z.number().int().nonnegative(),
    completedSessions: z.number().int().nonnegative(),
    improvingSkills: z.array(
      z.object({
        skillKey: z.string(),
        name: z.string(),
        band: masteryBandOnly,
      }),
    ),
    focusAreas: z.array(
      z.object({
        skillKey: z.string(),
        name: z.string(),
        priority: z.enum(["low", "medium", "high"]),
      }),
    ),
    newlyProducedExpressions: z.number().int().nonnegative(),
    domainCompetence: z.array(
      z.object({ domain: z.string(), band: masteryBandOnly }),
    ),
    estimatedCefrTrend: z
      .object({
        band: cefrLevel,
        direction: z.enum(["improving", "stable", "declining", "unknown"]),
      })
      .optional(),
  })
  .meta({ id: "ProgressSummaryResponse" });

/**
 * `speakingSecondsSoftLimit` is nullable on purpose: under the D1 topology
 * speaking minutes are not a secure entitlement (docs/15 §5.2), so the API
 * reports a measured value and an optional soft target, never a hard balance.
 */
export const EntitlementsResponseSchema = z
  .object({
    tier: z.enum(["free", "pro", "comp"]),
    remainingSessions: z.number().int().nonnegative(),
    sessionLimit: z.number().int().nonnegative(),
    windowResetsAt: timestamp,
    speakingSecondsSoftLimit: z.number().int().nonnegative().nullable(),
    measuredSpeakingSeconds: z.number().nonnegative(),
    blockedReason: z
      .enum([
        "no_sessions",
        "active_session",
        "flagged",
        "rate_limited",
        "no_speaking_minutes",
      ])
      .nullable()
      .optional(),
  })
  .meta({ id: "EntitlementsResponse" });

/** Every route docs/19 Phase D step 3 requires, as `[method, path]`. */
export const PHASE_D_ENDPOINTS = Object.freeze([
  ["post", "/v1/onboarding"],
  ["get", "/v1/settings"],
  ["post", "/v1/baseline-sessions"],
  ["get", "/v1/daily-missions/today"],
  ["get", "/v1/scenarios/recommendations"],
  ["get", "/v1/scenarios/{scenarioKey}/vocabulary"],
  ["post", "/v1/scenario-sessions"],
  ["get", "/v1/scenario-sessions/{sessionId}"],
  ["post", "/v1/scenario-sessions/{sessionId}/commands/{command}"],
  ["post", "/v1/scenario-sessions/{sessionId}/realtime-call"],
  ["post", "/v1/scenario-sessions/{sessionId}/utterances"],
  ["post", "/v1/scenario-sessions/{sessionId}/usage"],
  ["get", "/v1/scenario-sessions/{sessionId}/feedback"],
  ["post", "/v1/scenario-sessions/{sessionId}/retry-attempts"],
  ["post", "/v1/feedback/{feedbackItemId}/rating"],
  ["get", "/v1/review-items/due"],
  ["post", "/v1/review-items/{reviewItemId}/attempts"],
  ["get", "/v1/progress/summary"],
  ["get", "/v1/entitlements"],
] as const);

export const CONTRACT_SCHEMA_NAMES = Object.freeze([
  "ApiError",
  "CursorPage",
  "IdempotencyKey",
  "NormalizedUtterance",
  "RealtimeCallRequest",
  "RealtimeCallResponse",
  "CreateScenarioSessionRequest",
  "ScenarioSessionResponse",
  "SessionAnalysis",
  "RetryAssessment",
  "BaselineAssessment",
  "ExpressionNormalization",
  "FeedbackRatingRequest",
  "ReviewResultRequest",
  "OnboardingRequest",
  "OnboardingResponse",
  "LearnerSettingsResponse",
  "BaselineSessionRequest",
  "DailyMissionResponse",
  "ScenarioRecommendationsResponse",
  "ScenarioVocabularyResponse",
  "SessionCommandRequest",
  "SubmitUtteranceRequest",
  "SubmitUtteranceResponse",
  "SessionUsageRequest",
  "SessionFeedbackResponse",
  "RetryAttemptRequest",
  "DueReviewResponse",
  "ProgressSummaryResponse",
  "EntitlementsResponse",
] as const);
export const ScenarioVocabularyResponseSchema = z
  .object({
    scenarioKey: z.string(),
    scenarioVersion: z.number().int().positive(),
    items: z.array(
      z.object({
        id: z.string().uuid(),
        key: z.string(),
        lemma: z.string().min(1),
        itemType: z.enum([
          "word",
          "expression",
          "collocation",
          "sentence_frame",
          "discourse_marker",
        ]),
        cefrLevel: z.string().nullable(),
        localizedGlosses: z.record(z.string(), z.string()),
      }),
    ),
  })
  .meta({ id: "ScenarioVocabularyResponse" });
export type ScenarioVocabulary = z.infer<
  typeof ScenarioVocabularyResponseSchema
>;
export type SessionAnalysis = z.infer<typeof SessionAnalysisSchema>;
export type RetryAssessment = z.infer<typeof RetryAssessmentSchema>;
export type BaselineAssessment = z.infer<typeof BaselineAssessmentSchema>;
export type NormalizedUtteranceContract = z.infer<
  typeof NormalizedUtteranceSchema
>;
