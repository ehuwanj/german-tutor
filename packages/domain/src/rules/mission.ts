/**
 * docs/13-learning-rules.md §9 — Daily Mission selection.
 *
 * A short ordered policy, not a model call. The ordering encodes product
 * priorities: finish what you started, make returning easy, then clear due
 * review, then close a failed retry, then recommend something new.
 *
 * The re-entry branches deliberately avoid a backlog: a learner returning after a
 * week gets one easy familiar scenario, never an accumulated pile
 * (docs/11-ux-flows.md §3).
 */

import type {
  DailyMissionType,
  DifficultyMode,
  MissionSelectionRule,
} from "../types.js";
import { learningRulesV1 } from "./config.js";

const rules = learningRulesV1.mission;

export interface MissionContext {
  /** Hours since an incomplete session, when one exists. */
  hoursSinceIncompleteSession?: number | undefined;
  /** Undefined for a learner who has never had a session. */
  daysSinceLastSession?: number | undefined;
  dueReviewItemCount: number;
  hasFailedRetryFromLastSession: boolean;
  consecutiveDismissals: number;
  preferredSessionMinutes: number;
  /** Whether a previously completed `taskSuccess = full` scenario exists to reuse. */
  hasCompletedFullSuccessScenario: boolean;
}

export interface SelectedMission {
  type: DailyMissionType;
  selectionRule: MissionSelectionRule;
  estimatedMinutes: number;
  difficultyMode?: DifficultyMode;
  restrictToPreviouslyCompleted?: boolean;
  requireZeroDifficultyMismatch?: boolean;
  suppressBacklogCount?: boolean;
  followUpSpeakingMinutes?: number;
}

export function selectDailyMission(context: MissionContext): SelectedMission {
  const estimatedMinutes = missionDurationMinutes(
    context.preferredSessionMinutes,
    context.consecutiveDismissals,
  );

  const incompleteHours = context.hoursSinceIncompleteSession;
  if (
    incompleteHours !== undefined &&
    incompleteHours <= rules.resumeWindowHours
  ) {
    return {
      type: "resume",
      selectionRule: "resume_incomplete",
      estimatedMinutes,
    };
  }

  const inactiveDays = context.daysSinceLastSession;

  if (inactiveDays !== undefined && inactiveDays >= rules.longInactivityDays) {
    return {
      type: "scenario",
      selectionRule: "long_inactivity_restart",
      estimatedMinutes,
      difficultyMode: "easy",
      // Only restrict to prior successes if one exists; otherwise a returning
      // learner with no completed scenario would have nothing to be offered.
      restrictToPreviouslyCompleted: context.hasCompletedFullSuccessScenario,
      suppressBacklogCount: true,
    };
  }

  if (
    inactiveDays !== undefined &&
    inactiveDays >= rules.shortInactivityMinDays &&
    inactiveDays <= rules.shortInactivityMaxDays
  ) {
    return {
      type: "scenario",
      selectionRule: "short_inactivity_familiar",
      estimatedMinutes,
      requireZeroDifficultyMismatch: true,
      suppressBacklogCount: true,
    };
  }

  const lastSessionIsRecent =
    inactiveDays !== undefined &&
    inactiveDays * 24 < rules.recentSessionWindowHours;

  if (
    context.dueReviewItemCount >= rules.reviewQueueTriggerCount &&
    lastSessionIsRecent
  ) {
    return {
      type: "review",
      selectionRule: "review_then_speak",
      estimatedMinutes,
      followUpSpeakingMinutes: rules.reviewFollowUpSpeakingMinutes,
    };
  }

  if (context.hasFailedRetryFromLastSession) {
    return {
      type: "micro_speaking",
      selectionRule: "failed_retry_followup",
      estimatedMinutes,
    };
  }

  return {
    type: "scenario",
    selectionRule: "top_ranked_scenario",
    estimatedMinutes,
  };
}

/**
 * docs/13 §9 — clamp to [5, 10], then halve after repeated dismissals with a floor
 * of 2. Shrinking the ask is the response to disengagement; escalating it is not.
 */
export function missionDurationMinutes(
  preferredSessionMinutes: number,
  consecutiveDismissals: number,
): number {
  const clamped = Math.min(
    rules.maxDurationMinutes,
    Math.max(rules.minDurationMinutes, preferredSessionMinutes),
  );
  if (consecutiveDismissals < rules.dismissalsBeforeShortening) return clamped;
  return Math.max(rules.shortenedDurationFloorMinutes, Math.floor(clamped / 2));
}
