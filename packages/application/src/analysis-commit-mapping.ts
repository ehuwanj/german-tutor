/**
 * Bridges a validated `SessionAnalysis` to the Step 5 transactional commit
 * (docs/20 Step 9 task 5).
 *
 * Without this, the validation pipeline has nowhere to go: the closure produces a
 * sanitized analysis and the persistence layer expects a `ValidatedLearningCommit`
 * with resolved ids, derived normalized keys, and rule-computed evidence weights.
 * The model never supplies any of those — deriving them here is what keeps the
 * learning rules authoritative and the analysis output advisory.
 */

import type { SessionAnalysis } from "@ai-tutor/contracts";
import {
  buildNormalizedKey,
  createReviewItemsForSession,
  effectiveEvidence,
  evidenceBaseWeight,
  isEvidenceModalityCompatible,
  learningRulesV1,
  type DifficultyMode,
  type ErrorCategory,
  type EvidenceWeightInput,
  type HintLevel,
  type LearningEvidenceKind,
} from "@ai-tutor/domain";

export interface AnalysisCommitContext {
  userId: string;
  scenarioSessionId: string;
  analysisVersion: string;
  promptKey: string;
  promptVersion: string;
  modelId: string;
  outputSchemaVersion: number;
  difficultyMode: DifficultyMode;
  /** Explicit clock input; nothing here reads the system time. */
  now: string;
  skillIdByKey: ReadonlyMap<string, string>;
  vocabularyIdByLemma: ReadonlyMap<string, string>;
  messageIdByTurnIndex: ReadonlyMap<number, string>;
}

export interface MappedCommitEvidence {
  sourceMessageId?: string;
  errorOccurrenceIndex?: number;
  skillId?: string;
  vocabularyItemId?: string;
  kind: string;
  hintLevel?: number;
  rawWeight: number;
  effectiveWeight: number;
  modality: "speech" | "text";
  confidence: number;
  independent: boolean;
}

export interface MappedCommitOccurrence {
  sourceMessageId?: string;
  skillId?: string;
  category: string;
  normalizedKey: string;
  originalText: string;
  correctedText: string;
  confidence: number;
  blockedCommunication: boolean;
  localizationConfidence?: number;
}

export interface MappedCommitFeedback {
  rank: 1 | 2 | 3;
  category: string;
  titleZh: string;
  explanationZh?: string;
  originalText?: string;
  correctedText?: string;
  naturalAlternative?: string;
  communicationImpact: string;
  confidence?: number;
  occurrenceIndex?: number;
}

export interface MappedCommitReview {
  sourceType: string;
  sourceId?: string;
  reviewType: string;
  skillId?: string;
  vocabularyItemId?: string;
  payload: Record<string, string | number | boolean | null>;
  intervalIndex: number;
  dueAt: string;
}

export interface MappedLearningCommit {
  userId: string;
  scenarioSessionId: string;
  analysisVersion: string;
  promptKey: string;
  promptVersion: string;
  modelId: string;
  outputSchemaVersion: number;
  learningRulesVersion: number;
  taskSuccess: string;
  comprehensibility?: string;
  audioQualityObserved?: string;
  overallConfidence?: number;
  strength: Record<string, string | number | null>;
  retryTask: Record<string, string | string[] | null>;
  satisfiedSemanticChecks: string[];
  occurrences: MappedCommitOccurrence[];
  evidence: MappedCommitEvidence[];
  feedback: MappedCommitFeedback[];
  reviewItems: MappedCommitReview[];
}

export function mapAnalysisToLearningCommit(
  analysis: SessionAnalysis,
  context: AnalysisCommitContext,
): MappedLearningCommit {
  const occurrences = analysis.errorOccurrences.map((occurrence) => {
    const skillId =
      occurrence.skillKey === null
        ? undefined
        : context.skillIdByKey.get(occurrence.skillKey);
    return omitUndefined<MappedCommitOccurrence>({
      sourceMessageId: context.messageIdByTurnIndex.get(
        occurrence.sourceTurnIndex,
      ),
      skillId,
      category: occurrence.category,
      // Derived here, never taken from the model: aggregation depends on a stable
      // key shape (docs/13 §1).
      normalizedKey: buildNormalizedKey({
        category: occurrence.category as ErrorCategory,
        ...(occurrence.skillKey === null
          ? {}
          : { skillKey: occurrence.skillKey }),
        correctedText: occurrence.correctedDe,
      }),
      originalText: occurrence.originalDe,
      correctedText: occurrence.correctedDe,
      confidence: occurrence.confidence,
      blockedCommunication: occurrence.blockedCommunication,
      localizationConfidence: occurrence.localizationConfidence ?? undefined,
    });
  });

  const seenKinds = new Set<string>();
  const evidence: MappedCommitEvidence[] = [];

  for (const item of analysis.skillEvidence) {
    const skillId = context.skillIdByKey.get(item.skillKey);
    // An unresolvable skill would otherwise become a null-skill row that credits
    // nothing and cannot be recomputed from the evidence chain.
    if (skillId === undefined) continue;

    const kind = item.kind as LearningEvidenceKind;
    const modality = "speech" as const;
    if (!isEvidenceModalityCompatible({ kind, modality })) continue;

    const independent = !seenKinds.has(kind);
    seenKinds.add(kind);

    // The contract types hint level as a bounded number; the domain wants the
    // literal union, and the schema has already enforced the 0–3 range.
    const weightInput: EvidenceWeightInput = {
      kind,
      hintLevel: item.hintLevel as HintLevel,
      ...(kind === "spoken_error"
        ? { occurrenceConfidence: item.confidence }
        : {}),
    };

    evidence.push(
      omitUndefined<MappedCommitEvidence>({
        sourceMessageId: context.messageIdByTurnIndex.get(item.sourceTurnIndex),
        skillId,
        kind,
        hintLevel: item.hintLevel,
        rawWeight: evidenceBaseWeight(weightInput),
        // The rules compute this, not the model: analysis output is advisory and
        // must never set its own mastery impact (docs/13 §3.4).
        effectiveWeight: effectiveEvidence({
          ...weightInput,
          analysisConfidence: item.confidence,
          modality,
          difficultyMode: context.difficultyMode,
          isFirstOfKindThisSession: independent,
        }),
        modality,
        confidence: item.confidence,
        independent,
      }),
    );
  }

  const feedback = analysis.feedbackItems.map((item) =>
    omitUndefined<MappedCommitFeedback>({
      rank: item.rank,
      category: item.category,
      titleZh: item.titleZh,
      explanationZh: item.explanationZh,
      originalText: item.originalDe ?? undefined,
      correctedText: item.correctedDe ?? undefined,
      naturalAlternative: item.naturalAlternativeDe ?? undefined,
      communicationImpact: item.communicationImpact,
      confidence: item.confidence,
      occurrenceIndex: item.relatedOccurrenceIndex ?? undefined,
    }),
  );

  const created = createReviewItemsForSession(
    {
      // Pattern-derived `correction_rebuild` items (docs/13 §7.1, first bullet)
      // are created inside the commit's learner-state stage. `review_items.source_id` is a uuid, and
      // an ErrorPattern's id does not exist until the commit transaction upserts
      // it in a later stage. Emitting the normalized key instead would fail the
      // uuid cast, and emitting null would break the
      // (user, source_type, source_id, rules_version) idempotency key so replays
      // duplicate. At that later stage the persisted pattern id is known.
      touchedPatterns: [],
      acceptedExpressionIds: analysis.expressionCandidates
        .map((candidate) => context.vocabularyIdByLemma.get(candidate.lemmaDe))
        .filter((id): id is string => id !== undefined),
      skillIdsWithNegativeEvidence: evidence
        .filter(
          (item) => item.effectiveWeight < 0 && item.skillId !== undefined,
        )
        .map((item) => item.skillId as string),
    },
    context.now,
  );

  const reviewItems = created.map((item) =>
    omitUndefined<MappedCommitReview>({
      sourceType: item.sourceType,
      sourceId: item.sourceId,
      reviewType: item.reviewType,
      skillId: item.sourceType === "skill" ? item.sourceId : undefined,
      vocabularyItemId:
        item.sourceType === "vocabulary_item" ? item.sourceId : undefined,
      payload: { analysisVersion: context.analysisVersion },
      intervalIndex: item.intervalIndex,
      dueAt: item.dueAt,
    }),
  );

  return omitUndefined<MappedLearningCommit>({
    userId: context.userId,
    scenarioSessionId: context.scenarioSessionId,
    analysisVersion: context.analysisVersion,
    promptKey: context.promptKey,
    promptVersion: context.promptVersion,
    modelId: context.modelId,
    outputSchemaVersion: context.outputSchemaVersion,
    learningRulesVersion: learningRulesV1.version,
    taskSuccess: analysis.taskSuccess,
    comprehensibility: analysis.comprehensibility,
    audioQualityObserved: analysis.audioQualityObserved,
    overallConfidence: analysis.overallConfidence,
    strength: analysis.strength,
    retryTask: analysis.retryTask,
    satisfiedSemanticChecks: analysis.satisfiedSemanticChecks,
    occurrences,
    evidence,
    feedback,
    reviewItems,
  });
}

/** Drops undefined keys so `exactOptionalPropertyTypes` consumers stay happy. */
function omitUndefined<T extends object>(value: Record<string, unknown>): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as T;
}
