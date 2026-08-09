/**
 * docs/13-learning-rules.md §8 — recommendation scoring.
 *
 * The score is a weighted sum of eight named terms. Each term's contribution is
 * returned alongside the total, because "Why this?" copy is generated from the two
 * highest positive contributors using fixed templates — never from free model prose
 * (docs/19 Phase G step 3).
 */

import type { CefrLevel, PriorityLevel } from "../types.js";
import { learningRulesV1 } from "./config.js";

const rules = learningRulesV1.recommendation;

export interface ScenarioCandidate {
  scenarioKey: string;
  domain: string;
  cefrMin: CefrLevel;
  cefrMax: CefrLevel;
  estimatedMinutes: number;
  feedbackFocusSkillKeys: readonly string[];

  /** How many of the learner's sampled due targets this scenario can weave in. */
  weavableDueTargetCount: number;
  dueTargetSampleSize: number;

  activeGoalDomain: string;
  adjacentGoalDomains: readonly string[];
  activePatternPriorityBySkillKey: Readonly<Record<string, PriorityLevel>>;
  unassistedSuccessesLast7Days: number;
  attemptCount: number;
  /** Sessions elapsed since this scenario was last attempted; undefined if never. */
  sessionsSinceLastAttempt?: number | undefined;
  estimatedCefr: CefrLevel;
  preferredSessionMinutes: number;
}

export type PositiveTerm =
  | "goalRelevance"
  | "dueTargetCoverage"
  | "weaknessPriority"
  | "productionNeed"
  | "novelty";

export type PenaltyTerm =
  "repetitionPenalty" | "difficultyMismatch" | "durationMismatch";

export type ScoreContributions = Record<PositiveTerm | PenaltyTerm, number>;

export interface ScoredScenario {
  scenarioKey: string;
  score: number;
  contributions: ScoreContributions;
}

export function scoreScenario(candidate: ScenarioCandidate): ScoredScenario {
  const { positive, penalties } = rules.weights;

  const contributions: ScoreContributions = {
    goalRelevance: normalizeZero(
      positive.goalRelevance * goalRelevance(candidate),
    ),
    dueTargetCoverage: normalizeZero(
      positive.dueTargetCoverage * dueTargetCoverage(candidate),
    ),
    weaknessPriority: normalizeZero(
      positive.weaknessPriority * weaknessPriority(candidate),
    ),
    productionNeed: normalizeZero(
      positive.productionNeed * productionNeed(candidate),
    ),
    novelty: normalizeZero(positive.novelty * novelty(candidate)),
    repetitionPenalty: normalizeZero(
      -penalties.repetitionPenalty * repetitionPenalty(candidate),
    ),
    difficultyMismatch: normalizeZero(
      -penalties.difficultyMismatch * difficultyMismatch(candidate),
    ),
    durationMismatch: normalizeZero(
      -penalties.durationMismatch * durationMismatch(candidate),
    ),
  };

  const score = Object.values(contributions).reduce(
    (total, value) => total + value,
    0,
  );
  return { scenarioKey: candidate.scenarioKey, score, contributions };
}

function goalRelevance(candidate: ScenarioCandidate): number {
  if (candidate.domain === candidate.activeGoalDomain)
    return rules.goalRelevanceScores.exact;
  if (candidate.adjacentGoalDomains.includes(candidate.domain)) {
    return rules.goalRelevanceScores.adjacent;
  }
  return rules.goalRelevanceScores.unrelated;
}

function dueTargetCoverage(candidate: ScenarioCandidate): number {
  const sampleSize = Math.min(
    candidate.dueTargetSampleSize,
    rules.dueTargetSampleSize,
  );
  if (sampleSize <= 0) return 0;
  return clamp01(candidate.weavableDueTargetCount / sampleSize);
}

function weaknessPriority(candidate: ScenarioCandidate): number {
  const scores = candidate.feedbackFocusSkillKeys
    .map((skillKey) => candidate.activePatternPriorityBySkillKey[skillKey])
    .filter((priority): priority is PriorityLevel => priority !== undefined)
    .map((priority) => learningRulesV1.priorityScores[priority]);
  return scores.length === 0 ? 0 : Math.max(...scores);
}

function productionNeed(candidate: ScenarioCandidate): number {
  return clamp01(
    1 -
      candidate.unassistedSuccessesLast7Days /
        rules.productionNeedSuccessTarget,
  );
}

function novelty(candidate: ScenarioCandidate): number {
  if (candidate.attemptCount === 0) return rules.noveltyScores.never;
  if (candidate.attemptCount === 1) return rules.noveltyScores.once;
  return rules.noveltyScores.repeated;
}

function repetitionPenalty(candidate: ScenarioCandidate): number {
  const since = candidate.sessionsSinceLastAttempt;
  if (since === undefined) return rules.repetitionPenaltyScores.none;
  if (since <= rules.repetitionPenaltyWithinSessions)
    return rules.repetitionPenaltyScores.recent;
  if (since <= rules.repetitionPenaltyWithinSessionsWeak) {
    return rules.repetitionPenaltyScores.older;
  }
  return rules.repetitionPenaltyScores.none;
}

function difficultyMismatch(candidate: ScenarioCandidate): number {
  const learnerIndex = bandIndex(candidate.estimatedCefr);
  const minIndex = bandIndex(candidate.cefrMin);
  const maxIndex = bandIndex(candidate.cefrMax);
  if (
    learnerIndex === undefined ||
    minIndex === undefined ||
    maxIndex === undefined
  )
    return 0;
  const scenarioMid = (minIndex + maxIndex) / 2;
  return clamp01(
    Math.abs(scenarioMid - learnerIndex) / rules.difficultyMismatchDivisor,
  );
}

function bandIndex(band: CefrLevel): number | undefined {
  const index = rules.cefrBandOrder.indexOf(band);
  return index === -1 ? undefined : index;
}

function durationMismatch(candidate: ScenarioCandidate): number {
  if (candidate.preferredSessionMinutes <= 0) return 0;
  return clamp01(
    Math.abs(candidate.estimatedMinutes - candidate.preferredSessionMinutes) /
      candidate.preferredSessionMinutes,
  );
}

/**
 * Ties break toward higher novelty, then the shorter scenario, then the key — the
 * last step only so ordering is deterministic for tests and for a stable UI.
 */
export function rankScenarios(
  candidates: readonly ScenarioCandidate[],
): ScoredScenario[] {
  const scored = candidates.map((candidate) => ({
    candidate,
    scored: scoreScenario(candidate),
  }));

  scored.sort((a, b) => {
    const byScore = b.scored.score - a.scored.score;
    if (Math.abs(byScore) > 1e-12) return byScore;

    const byNovelty = novelty(b.candidate) - novelty(a.candidate);
    if (Math.abs(byNovelty) > 1e-12) return byNovelty;

    const byDuration =
      a.candidate.estimatedMinutes - b.candidate.estimatedMinutes;
    if (byDuration !== 0) return byDuration;

    return a.candidate.scenarioKey.localeCompare(b.candidate.scenarioKey);
  });

  return scored.map((entry) => entry.scored);
}

const POSITIVE_TERMS: readonly PositiveTerm[] = [
  "goalRelevance",
  "dueTargetCoverage",
  "weaknessPriority",
  "productionNeed",
  "novelty",
];

/**
 * The two highest positive contributors, for the fixed zh templates in docs/13
 * §8.1. Penalties are never surfaced: telling a learner why a scenario scored
 * *badly* is not a recommendation.
 */
export function whyThisTemplateKeys(
  contributions: ScoreContributions,
): PositiveTerm[] {
  return POSITIVE_TERMS.filter((term) => contributions[term] > 0)
    .sort((a, b) => contributions[b] - contributions[a] || a.localeCompare(b))
    .slice(0, rules.whyThisTermCount);
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/**
 * Collapses `-0` to `0`. Negating a zero-valued penalty produces `-0`, which is
 * invisible in arithmetic but not under `Object.is`, JSON round-trips, or a
 * database equality check — a trap not worth leaving in stored scores.
 */
function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}
