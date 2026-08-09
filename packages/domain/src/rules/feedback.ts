/**
 * docs/13-learning-rules.md §10 — feedback selection.
 *
 * At most three items, because a learner can act on a few things and not on
 * fifteen transcript annotations. The suppression rules matter as much as the
 * ranking: a low-confidence correction, a correction the learner has rejected, and
 * the same point repeated without new evidence all cost more trust than they earn.
 */

import type { CommunicationImpact, DailyMissionType } from "../types.js";
import { learningRulesV1 } from "./config.js";

const rules = learningRulesV1.feedback;

export interface FeedbackCandidate {
  candidateId: string;
  communicationImpact: CommunicationImpact;
  patternOccurrenceCount: number;
  /** True when the pattern is suppressed by disputes (docs/13 §5.4). */
  patternDisputeSuppressed: boolean;
  alignsWithScenarioTargets: boolean;
  correctionConfidence: number;
  /** Surfaced in each of the last two sessions. */
  surfacedInLastTwoSessions: boolean;
  /** A failure since it was last surfaced, which makes repeating it justified. */
  hadInterveningFailure: boolean;
}

export interface FeedbackSelectionContext {
  missionType: DailyMissionType;
}

export interface SelectedFeedbackItem extends FeedbackCandidate {
  rank: number;
  score: number;
}

export function feedbackScore(candidate: FeedbackCandidate): number {
  const weights = rules.weights;
  const recurrence =
    Math.min(candidate.patternOccurrenceCount, rules.recurrenceCap) /
    rules.recurrenceCap;

  return (
    weights.communicationImpact *
      rules.communicationImpactScores[candidate.communicationImpact] +
    weights.recurrence * recurrence +
    weights.targetAlignment * (candidate.alignsWithScenarioTargets ? 1 : 0) +
    weights.correctionConfidence * clamp01(candidate.correctionConfidence)
  );
}

function isSuppressed(candidate: FeedbackCandidate): boolean {
  if (candidate.correctionConfidence < rules.suppressBelowConfidence)
    return true;
  if (candidate.patternDisputeSuppressed) return true;
  // Repetition without new evidence reads as nagging rather than teaching.
  if (candidate.surfacedInLastTwoSessions && !candidate.hadInterveningFailure)
    return true;
  return false;
}

export function selectFeedbackItems(
  candidates: readonly FeedbackCandidate[],
  context: FeedbackSelectionContext,
): SelectedFeedbackItem[] {
  const limit =
    context.missionType === "micro_speaking"
      ? rules.maxItemsMicroSpeaking
      : rules.maxItems;

  return candidates
    .filter((candidate) => !isSuppressed(candidate))
    .map((candidate) => ({ candidate, score: feedbackScore(candidate) }))
    .sort((a, b) => {
      const byScore = b.score - a.score;
      if (Math.abs(byScore) > 1e-12) return byScore;
      return a.candidate.candidateId.localeCompare(b.candidate.candidateId);
    })
    .slice(0, limit)
    .map((entry, index) => ({
      ...entry.candidate,
      rank: index + 1,
      score: entry.score,
    }));
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
