/**
 * Retry closure and feedback rating (docs/20 Step 9 task 7).
 *
 * Two product invariants live here:
 *
 * 1. A spoken retry is *separate* evidence. It closes the "no feedback dead end"
 *    loop (docs/00 §4) but must never extend the roleplay turn count, or a learner
 *    could reach the Scenario minimum without doing the Scenario (ADR 002).
 * 2. Only `not_an_error` reverses evidence. "Not helpful" is a usefulness signal;
 *    treating it as a correctness claim would let mild annoyance erase a correct
 *    observation (docs/13 §5.4).
 */

import type {
  NormalizedUtteranceContract,
  RetryAssessment,
} from "@ai-tutor/contracts";
import {
  effectiveEvidence,
  evidenceBaseWeight,
  isEvidenceModalityCompatible,
  learningRulesV1,
  type DifficultyMode,
  type HintLevel,
  type LearningEvidenceKind,
} from "@ai-tutor/domain";
import type { PedagogyAnalysisProvider } from "./ports.js";

export interface RetryEvidenceCommitPort {
  commitRetryEvidence(input: {
    attemptId: string;
    userId: string;
    scenarioSessionId: string;
    skillId?: string;
    vocabularyItemId?: string;
    kind: LearningEvidenceKind;
    hintLevel: HintLevel;
    rawWeight: number;
    effectiveWeight: number;
    modality: "speech" | "text";
    confidence: number;
    independent: boolean;
    learningRulesVersion: number;
    /** Always true here; the persistence layer relies on it to keep turns separate. */
    isRetryAttempt: true;
    /** Always false; a retry never advances the Scenario's speaking minimum. */
    countsTowardTurnMinimum: false;
  }): Promise<{ applied: boolean }>;
}

export type FeedbackRating = "helpful" | "not_helpful" | "not_an_error";

export interface FeedbackDisputePort {
  rate(input: {
    userId: string;
    feedbackItemId: string;
    rating: FeedbackRating;
  }): Promise<void>;
  /** Marks the occurrence disputed and replays the derived evidence chain. */
  dispute(input: { userId: string; feedbackItemId: string }): Promise<void>;
}

/** docs/14 §5.1 — how a retry assessment becomes an evidence kind. */
export function retryOutcomeToEvidenceKind(
  assessment: RetryAssessment,
): LearningEvidenceKind {
  const produced =
    assessment.producedTarget && assessment.correctnessDe !== "incorrect";
  if (!produced) return "spoken_error";
  return assessment.hintLevelUsed === 0
    ? "spoken_unassisted_success"
    : "spoken_hinted_success";
}

export interface RetryClosureInput {
  userId: string;
  scenarioSessionId: string;
  utterance: NormalizedUtteranceContract;
  difficultyMode: DifficultyMode;
  targetSkillId?: string;
  targetVocabularyItemId?: string;
  retryTask?: { promptZh: string; expectedElementsDe: readonly string[] };
  /** Stable id so a replayed submission does not double-credit. */
  attemptId?: string;
}

export interface RetryClosureResult {
  applied: boolean;
  assessment: RetryAssessment;
}

export class RetryClosureService {
  private readonly appliedAttempts = new Set<string>();

  constructor(
    private readonly provider: PedagogyAnalysisProvider,
    private readonly commits: RetryEvidenceCommitPort,
  ) {}

  async execute(input: RetryClosureInput): Promise<RetryClosureResult> {
    const attemptId = input.attemptId ?? `${input.scenarioSessionId}:retry`;
    const assessment = await this.provider.assessRetry({
      scenarioSessionId: input.scenarioSessionId,
      utterance: input.utterance,
      ...(input.retryTask ? { retryTask: input.retryTask } : {}),
    });

    if (this.appliedAttempts.has(attemptId)) {
      return { applied: false, assessment };
    }

    const kind = retryOutcomeToEvidenceKind(assessment);
    const modality = input.utterance.modality;

    // A typed retry is still assessed and still shown to the learner; it simply
    // cannot earn spoken credit (invariant 6).
    if (!isEvidenceModalityCompatible({ kind, modality })) {
      return { applied: false, assessment };
    }

    const hintLevel = assessment.hintLevelUsed as HintLevel;
    const weightInput = {
      kind,
      hintLevel,
      ...(kind === "spoken_error"
        ? { occurrenceConfidence: assessment.confidence }
        : {}),
    };

    const committed = await this.commits.commitRetryEvidence({
      attemptId,
      userId: input.userId,
      scenarioSessionId: input.scenarioSessionId,
      ...(input.targetSkillId === undefined
        ? {}
        : { skillId: input.targetSkillId }),
      ...(input.targetVocabularyItemId === undefined
        ? {}
        : { vocabularyItemId: input.targetVocabularyItemId }),
      kind,
      hintLevel,
      rawWeight: evidenceBaseWeight(weightInput),
      effectiveWeight: effectiveEvidence({
        ...weightInput,
        analysisConfidence: assessment.confidence,
        modality,
        difficultyMode: input.difficultyMode,
        // A retry is a deliberate second attempt at a known target, so it is its
        // own first-of-kind observation for confidence purposes.
        isFirstOfKindThisSession: true,
      }),
      modality,
      confidence: assessment.confidence,
      independent: true,
      learningRulesVersion: learningRulesV1.version,
      isRetryAttempt: true,
      countsTowardTurnMinimum: false,
    });

    this.appliedAttempts.add(attemptId);
    return { applied: committed.applied, assessment };
  }
}

export class FeedbackRatingService {
  private readonly disputed = new Set<string>();

  constructor(private readonly port: FeedbackDisputePort) {}

  async rate(input: {
    userId: string;
    feedbackItemId: string;
    rating: FeedbackRating;
  }): Promise<void> {
    await this.port.rate(input);

    if (input.rating !== "not_an_error") return;
    if (this.disputed.has(input.feedbackItemId)) return;

    // Only a correctness claim reverses evidence; the persistence layer replays
    // the affected chain rather than subtracting a remembered delta.
    await this.port.dispute({
      userId: input.userId,
      feedbackItemId: input.feedbackItemId,
    });
    this.disputed.add(input.feedbackItemId);
  }
}
