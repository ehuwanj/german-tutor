/**
 * docs/13-learning-rules.md §4 — vocabulary staging.
 *
 * The ladder is deliberately asymmetric: promotion needs spoken production with
 * decreasing support, while a single failure never demotes. `unknown → reliable`
 * cannot be reached by recognition evidence alone (invariant 5).
 */

import type { HintLevel, VocabularyStage } from "../types.js";
import { learningRulesV1 } from "./config.js";

const rules = learningRulesV1.vocabulary;

const STAGE_ORDER: readonly VocabularyStage[] = [
  "unknown",
  "recognized",
  "understood",
  "recalled",
  "produced",
  "reliable",
];

export type VocabularyAttemptKind =
  | "exposure"
  | "recognition_success"
  | "comprehension_success"
  | "recall_success"
  | "spoken_production_success"
  | "spoken_production_failure";

export interface VocabularyAttempt {
  kind: VocabularyAttemptKind;
  hintLevel: HintLevel;
  sessionId: string;
  /** Local date `YYYY-MM-DD`; supplied by the caller so this stays pure. */
  occurredOn: string;
}

export interface VocabularyProgress {
  stage: VocabularyStage;
  /** Sessions contributing an unassisted spoken success, for the `reliable` gate. */
  unassistedSuccessSessionIds: readonly string[];
  unassistedSuccessDates: readonly string[];
  consecutiveSpokenFailures: number;
  /**
   * Highest hint level across the two most recent attempts — not an all-time
   * maximum. Immutable history lives in `HintEvent`.
   */
  currentHintDependencyLevel: HintLevel;
  /** Hint levels for the two most recent learner attempts, oldest first. */
  recentHintLevels?: readonly HintLevel[];
  /**
   * Outcomes of the last two spoken production attempts, oldest first. The
   * `reliable` gate needs this window rather than `consecutiveSpokenFailures`,
   * because a success resets the streak and would otherwise hide a failure that
   * happened one attempt earlier.
   */
  recentSpokenOutcomes?: readonly SpokenOutcome[];
}

export type SpokenOutcome = "success" | "failure";

const RECENT_SPOKEN_WINDOW = 2;
const RECENT_HINT_WINDOW = 2;

export function applyVocabularyAttempt(
  current: VocabularyProgress,
  attempt: VocabularyAttempt,
): VocabularyProgress {
  if (attempt.kind === "spoken_production_failure") {
    const recentSpokenOutcomes = pushOutcome(
      current.recentSpokenOutcomes,
      "failure",
    );
    const failures = current.consecutiveSpokenFailures + 1;
    const recentHintLevels = pushHintLevel(
      current.recentHintLevels,
      attempt.hintLevel,
    );
    const currentHintDependencyLevel = highestHintLevel(recentHintLevels);
    if (failures < rules.demotionConsecutiveFailures) {
      return {
        ...current,
        consecutiveSpokenFailures: failures,
        recentSpokenOutcomes,
        recentHintLevels,
        currentHintDependencyLevel,
      };
    }
    return {
      ...current,
      stage: demote(current.stage),
      consecutiveSpokenFailures: 0,
      recentSpokenOutcomes,
      recentHintLevels,
      currentHintDependencyLevel,
    };
  }

  const isUnassistedSpokenSuccess =
    attempt.kind === "spoken_production_success" && attempt.hintLevel === 0;

  const unassistedSuccessSessionIds = isUnassistedSpokenSuccess
    ? [...current.unassistedSuccessSessionIds, attempt.sessionId]
    : current.unassistedSuccessSessionIds;
  const unassistedSuccessDates = isUnassistedSpokenSuccess
    ? [...current.unassistedSuccessDates, attempt.occurredOn]
    : current.unassistedSuccessDates;

  const isSpokenAttempt = attempt.kind === "spoken_production_success";
  const isLearnerAttempt = attempt.kind !== "exposure";
  const recentHintLevels = isLearnerAttempt
    ? pushHintLevel(current.recentHintLevels, attempt.hintLevel)
    : (current.recentHintLevels ?? []);

  const next: VocabularyProgress = {
    stage: current.stage,
    unassistedSuccessSessionIds,
    unassistedSuccessDates,
    consecutiveSpokenFailures: 0,
    currentHintDependencyLevel: isUnassistedSpokenSuccess
      ? 0
      : highestHintLevel(recentHintLevels),
    recentHintLevels: isUnassistedSpokenSuccess ? [0] : recentHintLevels,
    recentSpokenOutcomes: isSpokenAttempt
      ? pushOutcome(current.recentSpokenOutcomes, "success")
      : (current.recentSpokenOutcomes ?? []),
  };

  return { ...next, stage: promote(current.stage, attempt, next) };
}

function pushHintLevel(
  window: readonly HintLevel[] | undefined,
  hintLevel: HintLevel,
): readonly HintLevel[] {
  return [...(window ?? []), hintLevel].slice(-RECENT_HINT_WINDOW);
}

function highestHintLevel(window: readonly HintLevel[]): HintLevel {
  return (window.length === 0 ? 0 : Math.max(...window)) as HintLevel;
}

function pushOutcome(
  window: readonly SpokenOutcome[] | undefined,
  outcome: SpokenOutcome,
): readonly SpokenOutcome[] {
  return [...(window ?? []), outcome].slice(-RECENT_SPOKEN_WINDOW);
}

function promote(
  stage: VocabularyStage,
  attempt: VocabularyAttempt,
  next: VocabularyProgress,
): VocabularyStage {
  switch (stage) {
    case "unknown":
      return "recognized";
    case "recognized":
      return attempt.kind === "recognition_success" ||
        attempt.kind === "comprehension_success"
        ? "understood"
        : stage;
    case "understood":
      return attempt.kind === "recall_success" &&
        attempt.hintLevel <= rules.recalledMaxHintLevel
        ? "recalled"
        : stage;
    case "recalled":
      return attempt.kind === "spoken_production_success" &&
        attempt.hintLevel <= rules.producedMaxHintLevel
        ? "produced"
        : stage;
    case "produced":
      return meetsReliableGate(next) ? "reliable" : stage;
    case "reliable":
      return stage;
  }
}

/**
 * `produced → reliable` requires repeated unassisted production, spread across
 * sessions and days, with a clean recent record. Spacing is the point: two
 * successes minutes apart demonstrate short-term recall, not durable production.
 */
function meetsReliableGate(next: VocabularyProgress): boolean {
  if ((next.recentSpokenOutcomes ?? []).includes("failure")) return false;
  if (
    next.unassistedSuccessSessionIds.length <
    rules.reliableMinUnassistedSuccesses
  )
    return false;

  const distinctSessions = new Set(next.unassistedSuccessSessionIds).size;
  if (distinctSessions < rules.reliableMinDistinctSessions) return false;

  const dates = [...next.unassistedSuccessDates].sort();
  const earliest = dates.at(0);
  const latest = dates.at(-1);
  if (earliest === undefined || latest === undefined) return false;
  return daysBetween(earliest, latest) >= rules.reliableMinDaysApart;
}

function demote(stage: VocabularyStage): VocabularyStage {
  const floorIndex = STAGE_ORDER.indexOf(rules.demotionFloorStage);
  const currentIndex = STAGE_ORDER.indexOf(stage);
  // Guard the floor at 0: a floor stage missing from the ladder would yield -1
  // and demote past the intended bottom.
  const nextIndex = Math.max(Math.max(0, floorIndex), currentIndex - 1);
  return STAGE_ORDER[nextIndex] ?? stage;
}

/** docs/13 §7.3 — hint dependency term for review prioritization. */
export function hintDependencyRatio(
  currentHintDependencyLevel: HintLevel,
): number {
  return currentHintDependencyLevel / rules.hintDependencyDivisor;
}

function daysBetween(earlier: string, later: string): number {
  const ms =
    Date.parse(`${later}T00:00:00Z`) - Date.parse(`${earlier}T00:00:00Z`);
  return Math.floor(ms / 86_400_000);
}
