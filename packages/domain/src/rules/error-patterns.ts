/**
 * docs/13-learning-rules.md §5 — error patterns.
 *
 * An `ErrorOccurrence` is raw evidence and is always kept. An `ErrorPattern` is an
 * aggregated hypothesis: it needs independent repetition across sessions before it
 * becomes an `active` weakness the product will act on. One mistake is never a
 * persistent weakness (AGENTS.md, invariants 2 and 3).
 */

import type {
  AudioQuality,
  ErrorCategory,
  ErrorPatternStatus,
  PriorityLevel,
} from "../types.js";
import { learningRulesV1 } from "./config.js";

const rules = learningRulesV1.errorPatterns;

export interface NormalizedKeyInput {
  category: ErrorCategory;
  skillKey?: string;
  correctedText: string;
}

/**
 * `{category}|{skillKey ?? 'none'}|{normalizedTargetForm}`, truncated to 120 chars.
 * The normalization is what lets independent occurrences aggregate at all, so it
 * must stay stable across versions.
 */
export function buildNormalizedKey({
  category,
  skillKey,
  correctedText,
}: NormalizedKeyInput): string {
  const normalizedTargetForm = correctedText
    .toLowerCase()
    .replace(/[.,!?;:()"“”„«»…\-–—/]/gu, " ")
    .trim()
    .replace(/\s+/gu, " ");
  return `${category}|${skillKey ?? "none"}|${normalizedTargetForm}`.slice(
    0,
    rules.normalizedKeyMaxLength,
  );
}

export interface CategoryNormalizationInput {
  category: ErrorCategory;
  localizationConfidence?: number;
  audioQuality: AudioQuality;
}

/**
 * docs/13 §1 — a specific phonetic or prosodic claim is only allowed when the
 * signal supports localizing it. Otherwise it degrades to a comprehensibility
 * observation rather than inventing a cause.
 */
export function normalizeCategoryForEvidence({
  category,
  localizationConfidence,
  audioQuality,
}: CategoryNormalizationInput): ErrorCategory {
  if (!rules.localizedPronunciationCategories.includes(category))
    return category;
  const localizable =
    audioQuality === "ok" &&
    (localizationConfidence ?? 0) >= rules.localizedPronunciationMinConfidence;
  return localizable ? category : rules.pronunciationFallbackCategory;
}

export interface QualifyingInput {
  category: ErrorCategory;
  confidence: number;
  disputed: boolean;
  sourceUtteranceEvidenceEligible: boolean;
}

export function isQualifyingOccurrence(input: QualifyingInput): boolean {
  if (input.disputed) return false;
  if (input.confidence < rules.qualifyingMinConfidence) return false;
  if (rules.nonQualifyingCategories.includes(input.category)) return false;
  return input.sourceUtteranceEvidenceEligible;
}

export interface PatternAggregate {
  status: ErrorPatternStatus;
  occurrenceCount: number;
  distinctSessionCount: number;
  disputedCount: number;
  /** Unassisted spoken successes on the pattern's skill since the last occurrence. */
  recentSuccessCount: number;
  /** Distinct sessions those successes came from, for the `resolved` gate. */
  recentSuccessSessionCount: number;
  meanConfidence: number;
  blockedObjective: boolean;
  skillInActiveGoalDomain: boolean;
  daysSinceLastOccurrence: number;
  daysSinceFirstOccurrence: number;
  /** True when this aggregation run included a new qualifying occurrence. */
  hasNewQualifyingOccurrence?: boolean;
}

export function isDisputeSuppressed(input: {
  occurrenceCount: number;
  disputedCount: number;
}): boolean {
  if (input.occurrenceCount <= 0) return false;
  return (
    input.disputedCount / input.occurrenceCount >= rules.disputeSuppressionRatio
  );
}

export function resolvePatternStatus(
  aggregate: PatternAggregate,
): ErrorPatternStatus {
  // A pattern the learner has mostly rejected loses its standing before any
  // promotion rule runs; disputed feedback must never strengthen learner state.
  if (isDisputeSuppressed(aggregate)) return "candidate";

  if (aggregate.hasNewQualifyingOccurrence === true) {
    // The 30-day window governs initial candidate promotion only. An established
    // pattern reactivates on new qualifying evidence regardless of its age.
    if (aggregate.status !== "candidate" || canActivate(aggregate)) {
      return "active";
    }
  }

  switch (aggregate.status) {
    case "candidate":
      return canActivate(aggregate) ? "active" : "candidate";
    case "active":
      return meetsImprovingGate(aggregate) ? "improving" : "active";
    case "improving":
      return meetsResolvedGate(aggregate) ? "resolved" : "improving";
    case "resolved":
      return "resolved";
  }
}

function canActivate(aggregate: PatternAggregate): boolean {
  return (
    aggregate.occurrenceCount >= rules.activationMinOccurrences &&
    aggregate.distinctSessionCount >= rules.activationMinDistinctSessions &&
    aggregate.daysSinceFirstOccurrence <= rules.activationWindowDays
  );
}

function meetsImprovingGate(aggregate: PatternAggregate): boolean {
  return (
    aggregate.recentSuccessCount >= rules.improvingMinSuccesses &&
    aggregate.daysSinceLastOccurrence >= rules.improvingQuietDays
  );
}

function meetsResolvedGate(aggregate: PatternAggregate): boolean {
  return (
    aggregate.recentSuccessCount >=
      rules.improvingMinSuccesses + rules.resolvedMinSuccesses &&
    aggregate.recentSuccessSessionCount >= rules.resolvedMinDistinctSessions &&
    aggregate.daysSinceLastOccurrence >= rules.resolvedQuietDays
  );
}

/** docs/13 §5.3 — evaluated in order; stale or shaky evidence cannot stay urgent. */
export function resolvePatternPriority(
  aggregate: PatternAggregate,
): PriorityLevel {
  if (aggregate.daysSinceLastOccurrence > rules.stalePriorityDays) return "low";
  if (
    aggregate.meanConfidence < rules.lowPriorityMeanConfidenceBelow &&
    !aggregate.blockedObjective
  ) {
    return "low";
  }
  if (
    aggregate.occurrenceCount >= rules.highPriorityMinOccurrences ||
    aggregate.blockedObjective ||
    aggregate.skillInActiveGoalDomain
  ) {
    return "high";
  }
  return "medium";
}
