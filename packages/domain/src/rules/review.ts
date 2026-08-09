/**
 * docs/13-learning-rules.md §7 — review scheduling.
 *
 * The spacing ladder is deterministic, including its jitter: scheduling must be
 * reproducible in tests, so the ±20 % spread comes from a hash of
 * `(reviewItemId, intervalIndex)` rather than a random number. `now` is always an
 * argument — nothing here reads a clock.
 */

import type {
  ErrorPatternStatus,
  HintLevel,
  PriorityLevel,
  ReviewItemStatus,
  ReviewSourceType,
  ReviewType,
  Timestamp,
} from "../types.js";
import { learningRulesV1 } from "./config.js";

const rules = learningRulesV1.review;
const MS_PER_DAY = 86_400_000;

export interface SessionReviewSources {
  touchedPatterns: readonly { patternId: string; status: ErrorPatternStatus }[];
  acceptedExpressionIds: readonly string[];
  skillIdsWithNegativeEvidence: readonly string[];
  /** Set only when the in-session retry failed. */
  failedRetryTargetId?: string | undefined;
}

export interface CreatedReviewItem {
  sourceType: ReviewSourceType;
  sourceId: string;
  reviewType: ReviewType;
  intervalIndex: number;
  dueAt: Timestamp;
}

/**
 * docs/13 §7.1 — at most one item per target. Only `candidate` and `active`
 * patterns earn review: an `improving` or `resolved` pattern is already on its way
 * out, and re-drilling it reads as nagging.
 */
export function createReviewItemsForSession(
  sources: SessionReviewSources,
  now: Timestamp,
): CreatedReviewItem[] {
  const items: CreatedReviewItem[] = [];
  const seen = new Set<string>();

  const push = (item: CreatedReviewItem): void => {
    const key = `${item.sourceType}|${item.sourceId}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push(item);
  };

  const firstInterval = addDays(now, intervalDaysAt(1));

  for (const pattern of sources.touchedPatterns) {
    if (pattern.status !== "candidate" && pattern.status !== "active") continue;
    push({
      sourceType: "error_pattern",
      sourceId: pattern.patternId,
      reviewType: "correction_rebuild",
      intervalIndex: 1,
      dueAt: firstInterval,
    });
  }

  for (const expressionId of sources.acceptedExpressionIds) {
    push({
      sourceType: "vocabulary_item",
      sourceId: expressionId,
      reviewType: "recall_from_intent",
      intervalIndex: 1,
      dueAt: firstInterval,
    });
  }

  for (const skillId of sources.skillIdsWithNegativeEvidence) {
    push({
      sourceType: "skill",
      sourceId: skillId,
      reviewType: "mini_roleplay",
      intervalIndex: 1,
      dueAt: firstInterval,
    });
  }

  if (sources.failedRetryTargetId !== undefined) {
    push({
      sourceType: "retry_target",
      sourceId: sources.failedRetryTargetId,
      reviewType: "spoken_production",
      intervalIndex: 0,
      dueAt: now,
    });
  }

  return items;
}

/** Idempotency key for review creation (docs/13 §7.1). */
export function buildReviewItemKey(
  userId: string,
  sourceType: ReviewSourceType,
  sourceId: string,
): string {
  return `${userId}|${sourceType}|${sourceId}|${learningRulesV1.version}`;
}

export interface ReviewItemSnapshot {
  reviewItemId: string;
  intervalIndex: number;
  status: ReviewItemStatus;
  consecutiveUnassistedSuccesses: number;
}

export interface ReviewAttempt {
  outcome: "unassisted_success" | "hinted_success" | "failure";
  hintLevelUsed: HintLevel;
}

export function applyReviewResult(
  item: ReviewItemSnapshot,
  attempt: ReviewAttempt,
  now: Timestamp,
): ReviewItemSnapshot & { dueAt: Timestamp } {
  const maxIndex = rules.intervalDays.length - 1;

  if (attempt.outcome === "failure") {
    const intervalIndex = Math.max(
      0,
      item.intervalIndex - rules.failureIndexDrop,
    );
    return {
      ...item,
      intervalIndex,
      status: "due",
      consecutiveUnassistedSuccesses: 0,
      dueAt: addDays(now, rules.failureDueInDays),
    };
  }

  const isUnassisted =
    attempt.outcome === "unassisted_success" && attempt.hintLevelUsed === 0;
  const holdsIndex = attempt.hintLevelUsed >= 2;
  const intervalIndex = holdsIndex
    ? item.intervalIndex
    : Math.min(maxIndex, item.intervalIndex + 1);

  const consecutiveUnassistedSuccesses = isUnassisted
    ? item.consecutiveUnassistedSuccesses + 1
    : 0;

  // Retirement is judged on the index the item had when it was answered: two
  // clean successes at the top of the ladder mean the target is durable.
  const retired =
    item.intervalIndex >= maxIndex &&
    consecutiveUnassistedSuccesses >= rules.retireAfterConsecutiveSuccesses;

  const factor = attempt.hintLevelUsed === 1 ? rules.hintedIntervalFactor : 1;
  const baseDays = intervalDaysAt(intervalIndex) * factor;

  return {
    ...item,
    intervalIndex,
    status: retired ? "retired" : "scheduled",
    consecutiveUnassistedSuccesses,
    dueAt: addDays(
      now,
      applyJitter(baseDays, item.reviewItemId, intervalIndex),
    ),
  };
}

function intervalDaysAt(index: number): number {
  return (
    rules.intervalDays[Math.min(index, rules.intervalDays.length - 1)] ?? 0
  );
}

/**
 * ±20 % spread derived from the item id, so items created together do not all come
 * due at the same moment while scheduling stays reproducible.
 */
function applyJitter(
  days: number,
  reviewItemId: string,
  intervalIndex: number,
): number {
  if (days === 0) return 0;
  const hash = fnv1a(`${reviewItemId}:${intervalIndex}`);
  const unit = (hash % 10_000) / 10_000; // 0..1
  const offset = (unit * 2 - 1) * rules.jitterRatio; // -0.2..+0.2
  return days * (1 + offset);
}

function fnv1a(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

function addDays(from: Timestamp, days: number): Timestamp {
  return new Date(Date.parse(from) + days * MS_PER_DAY).toISOString();
}

export interface QueueCandidate {
  reviewItemId: string;
  daysOverdue: number;
  intervalDays: number;
  weaknessPriority: PriorityLevel;
  matchesActiveGoalDomain: boolean;
  currentHintDependencyLevel: HintLevel;
  /** Share of catalog domains whose scenarios exercise the skill, 0..1. */
  crossScenarioUtility: number;
}

export function reviewScore(candidate: QueueCandidate): number {
  const weights = rules.queueWeights;
  // A zero interval means the item is due immediately, so treat any overdue time
  // as fully overdue rather than dividing by zero.
  const overdueRatio =
    candidate.intervalDays <= 0
      ? candidate.daysOverdue > 0
        ? 1
        : 0
      : clamp01(candidate.daysOverdue / candidate.intervalDays);

  return (
    weights.overdueRatio * overdueRatio +
    weights.weaknessPriority *
      learningRulesV1.priorityScores[candidate.weaknessPriority] +
    weights.goalRelevance * (candidate.matchesActiveGoalDomain ? 1 : 0) +
    weights.hintDependency *
      (candidate.currentHintDependencyLevel /
        learningRulesV1.vocabulary.hintDependencyDivisor) +
    weights.crossScenarioUtility * clamp01(candidate.crossScenarioUtility)
  );
}

/**
 * docs/13 §7.3 — a bounded queue. The cap is a product rule, not a performance
 * one: an unbounded backlog is exactly the shame-inducing pile the design forbids.
 */
export function selectDailyReviewQueue(
  candidates: readonly QueueCandidate[],
): QueueCandidate[] {
  return [...candidates]
    .sort((a, b) => {
      const delta = reviewScore(b) - reviewScore(a);
      if (Math.abs(delta) > 1e-12) return delta;
      return a.reviewItemId.localeCompare(b.reviewItemId);
    })
    .slice(0, rules.dailyQueueLimit);
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
