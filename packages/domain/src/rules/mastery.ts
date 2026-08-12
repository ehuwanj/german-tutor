/**
 * docs/13-learning-rules.md §3 — mastery model.
 *
 * Bounded multiplicative update rather than an opaque model, so mastery is
 * recomputable from the evidence chain. That property is what makes dispute
 * reversal (§5.4) and the audit trail possible: reverse a contribution by
 * replaying the chain without it, never by subtracting a remembered delta.
 *
 * Every function is pure and takes elapsed time as an explicit argument.
 */

import type {
  DifficultyMode,
  HintLevel,
  InputModality,
  LearningEvidenceKind,
  MasteryBand,
  MasteryTrend,
} from "../types.js";
import { learningRulesV1 } from "./config.js";

const rules = learningRulesV1.mastery;

export interface MasteryEstimate {
  mastery: number;
  estimateConfidence: number;
  evidenceCount: number;
}

/** The signed-weight inputs from docs/13 §3.3. */
export interface EvidenceWeightInput {
  kind: LearningEvidenceKind;
  /** Required for `spoken_hinted_success`. */
  hintLevel?: HintLevel | undefined;
  /** Required for `spoken_error`; selects the confidence tier. */
  occurrenceConfidence?: number | undefined;
  disputed?: boolean | undefined;
}

/** The full scaling inputs from docs/13 §3.4. */
export interface EvidenceApplication extends EvidenceWeightInput {
  /** Validated analysis confidence, 0..1. */
  analysisConfidence: number;
  modality: InputModality;
  difficultyMode: DifficultyMode;
  isFirstOfKindThisSession: boolean;
  /** Turns since the previous evidence for this skill; undefined when first this session. */
  turnsSincePreviousEvidence?: number | undefined;
}

export type SeedBand = "aboveBand" | "insideBand" | "belowBand";

export function seedSkillState(band: SeedBand): MasteryEstimate {
  const seed = rules.seed[band];
  return {
    mastery: seed.mastery,
    estimateConfidence: seed.confidence,
    evidenceCount: 0,
  };
}

export function evidenceBaseWeight(input: EvidenceWeightInput): number {
  if (input.disputed === true) return 0;

  if (input.kind === "spoken_hinted_success") {
    const level = input.hintLevel ?? 1;
    if (level === 0) return rules.evidenceWeights.spoken_unassisted_success;
    return rules.hintedSuccessWeights[level];
  }

  if (input.kind === "spoken_error") {
    const confidence = input.occurrenceConfidence ?? 0;
    if (confidence >= rules.spokenErrorHighConfidenceFrom) {
      return rules.spokenErrorWeights.highConfidence;
    }
    if (confidence >= rules.spokenErrorMediumConfidenceFrom) {
      return rules.spokenErrorWeights.mediumConfidence;
    }
    return rules.spokenErrorWeights.lowConfidence;
  }

  return rules.evidenceWeights[input.kind];
}

export function effectiveEvidence(input: EvidenceApplication): number {
  if (!isEvidenceModalityCompatible(input)) return 0;
  const weight = evidenceBaseWeight(input);
  const repeat = input.isFirstOfKindThisSession
    ? 1
    : rules.dependentEvidenceFactor;
  const scaled =
    weight *
    input.analysisConfidence *
    rules.modalityFactors[input.modality] *
    rules.difficultyFactors[input.difficultyMode] *
    repeat;
  return clamp(scaled, rules.effectiveEvidenceMin, rules.effectiveEvidenceMax);
}

export function applyEvidence(
  current: MasteryEstimate,
  input: EvidenceApplication,
): MasteryEstimate {
  if (!isEvidenceModalityCompatible(input)) return { ...current };
  const e = effectiveEvidence(input);
  const magnitude = Math.abs(e);

  // Every applied item counts, even a zero-weight one: the observation happened,
  // it just carries no signal about mastery.
  if (magnitude === 0) {
    return { ...current, evidenceCount: current.evidenceCount + 1 };
  }

  const alpha =
    rules.alphaBase +
    rules.alphaConfidenceSpan * (1 - current.estimateConfidence);
  const mastery =
    e > 0
      ? current.mastery + alpha * magnitude * (1 - current.mastery)
      : current.mastery - alpha * magnitude * current.mastery;

  const independence = isIndependent(input) ? 1 : rules.dependentEvidenceFactor;
  const estimateConfidence = Math.min(
    rules.confidenceMax,
    current.estimateConfidence +
      rules.confidenceGainPerEvidence * magnitude * independence,
  );

  return {
    mastery: clamp(mastery, rules.masteryMin, rules.masteryMax),
    estimateConfidence,
    evidenceCount: current.evidenceCount + 1,
  };
}

/**
 * Applies an already-normalized signed evidence weight during persistence
 * replay. The transaction stores the effective weight and whether the item was
 * independent, so replay never needs to reconstruct provider-era inputs.
 */
export function applyEffectiveEvidence(
  current: MasteryEstimate,
  effectiveWeight: number,
  independent: boolean,
): MasteryEstimate {
  const magnitude = Math.abs(effectiveWeight);
  if (magnitude === 0) {
    return { ...current, evidenceCount: current.evidenceCount + 1 };
  }
  const alpha =
    rules.alphaBase +
    rules.alphaConfidenceSpan * (1 - current.estimateConfidence);
  const mastery =
    effectiveWeight > 0
      ? current.mastery + alpha * magnitude * (1 - current.mastery)
      : current.mastery - alpha * magnitude * current.mastery;
  const independence = independent ? 1 : rules.dependentEvidenceFactor;
  return {
    mastery: clamp(mastery, rules.masteryMin, rules.masteryMax),
    estimateConfidence: Math.min(
      rules.confidenceMax,
      current.estimateConfidence +
        rules.confidenceGainPerEvidence * magnitude * independence,
    ),
    evidenceCount: current.evidenceCount + 1,
  };
}

export function recomputeMasteryFromEffectiveEvidence(
  seed: MasteryEstimate,
  chain: readonly { effectiveWeight: number; independent: boolean }[],
): MasteryEstimate {
  return chain.reduce(
    (state, item) =>
      applyEffectiveEvidence(state, item.effectiveWeight, item.independent),
    seed,
  );
}

/** Text input may never masquerade as one of the persisted spoken evidence kinds. */
export function isEvidenceModalityCompatible(
  input: Pick<EvidenceApplication, "kind" | "modality">,
): boolean {
  const isSpokenKind =
    input.kind === "spoken_unassisted_success" ||
    input.kind === "spoken_hinted_success" ||
    input.kind === "spoken_error";
  return !isSpokenKind || input.modality === "speech";
}

function isIndependent(input: EvidenceApplication): boolean {
  if (input.isFirstOfKindThisSession) return true;
  return (input.turnsSincePreviousEvidence ?? 0) >= rules.independenceTurnGap;
}

/**
 * Replays a whole evidence chain from a seed. Invariant 8 in docs/13 §11 requires
 * this to reproduce the incrementally stored value; invariant 4 relies on it to
 * reverse a disputed contribution.
 */
export function recomputeMastery(
  seed: MasteryEstimate,
  chain: readonly EvidenceApplication[],
): MasteryEstimate {
  return chain.reduce((state, item) => applyEvidence(state, item), seed);
}

/**
 * docs/13 §3.5 — confidence decays with inactivity; mastery never does, so an
 * absent learner is not punished, only re-estimated less confidently.
 */
export function decayConfidence(
  current: MasteryEstimate,
  daysSinceLastPractice: number,
): MasteryEstimate {
  const intervals = Math.floor(daysSinceLastPractice / rules.decayIntervalDays);
  if (intervals <= 0) return { ...current };
  const decayed = current.estimateConfidence * rules.decayFactor ** intervals;
  return {
    ...current,
    estimateConfidence: Math.max(rules.decayConfidenceFloor, decayed),
  };
}

export interface TrendInput {
  current: MasteryEstimate;
  /** Mastery from the snapshot 14 days ago, when one exists. */
  masteryAtWindowStart?: number;
}

/**
 * Float-comparison tolerance. Without it a delta the spec calls exactly +0.05
 * lands on the wrong side of IEEE-754 (`0.6 - 0.55 === 0.04999999999999993`) and
 * a genuinely improving learner is reported as `stable`.
 */
const TREND_EPSILON = 1e-9;

export function resolveTrend({
  current,
  masteryAtWindowStart,
}: TrendInput): MasteryTrend {
  if (masteryAtWindowStart === undefined) return "unknown";
  if (current.evidenceCount < rules.displayMinEvidenceCount) return "unknown";
  const delta = current.mastery - masteryAtWindowStart;
  if (delta >= rules.trendDelta - TREND_EPSILON) return "improving";
  if (delta <= -rules.trendDelta + TREND_EPSILON) return "declining";
  return "stable";
}

export function masteryBand(mastery: number): MasteryBand {
  if (mastery >= rules.bandThresholds.reliable) return "reliable";
  if (mastery >= rules.bandThresholds.mostlyReliable) return "mostly_reliable";
  if (mastery >= rules.bandThresholds.developing) return "developing";
  return "needs_practice";
}

/**
 * docs/13 §3.6 display gate. Callers must not render a band, a score, or a
 * percentage when this is false — thin evidence gets "还在收集证据" instead.
 */
export function shouldDisplayBand(current: MasteryEstimate): boolean {
  return (
    current.estimateConfidence >= rules.displayMinConfidence &&
    current.evidenceCount >= rules.displayMinEvidenceCount
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
