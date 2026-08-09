import { describe, expect, it } from "vitest";
import {
  missionDurationMinutes,
  selectDailyMission,
  type MissionContext,
} from "../src/rules/mission.js";

const context = (overrides: Partial<MissionContext> = {}): MissionContext => ({
  hoursSinceIncompleteSession: undefined,
  daysSinceLastSession: 1,
  dueReviewItemCount: 0,
  hasFailedRetryFromLastSession: false,
  consecutiveDismissals: 0,
  preferredSessionMinutes: 8,
  hasCompletedFullSuccessScenario: true,
  ...overrides,
});

describe("selectDailyMission policy order", () => {
  it("resumes an incomplete session from the last 48 hours first", () => {
    const mission = selectDailyMission(
      context({
        hoursSinceIncompleteSession: 47,
        dueReviewItemCount: 20,
        hasFailedRetryFromLastSession: true,
      }),
    );
    expect(mission.type).toBe("resume");
    expect(mission.selectionRule).toBe("resume_incomplete");
  });

  it("ignores an incomplete session older than 48 hours", () => {
    expect(
      selectDailyMission(context({ hoursSinceIncompleteSession: 49 })).type,
    ).not.toBe("resume");
  });

  it("offers a friendly restart after eight or more inactive days", () => {
    const mission = selectDailyMission(
      context({ daysSinceLastSession: 8, dueReviewItemCount: 30 }),
    );
    expect(mission.selectionRule).toBe("long_inactivity_restart");
    expect(mission.type).toBe("scenario");
    expect(mission.difficultyMode).toBe("easy");
    expect(mission.restrictToPreviouslyCompleted).toBe(true);
    expect(mission.suppressBacklogCount).toBe(true);
  });

  it("falls back to a familiar scenario when no full success exists yet", () => {
    const mission = selectDailyMission(
      context({
        daysSinceLastSession: 10,
        hasCompletedFullSuccessScenario: false,
      }),
    );
    expect(mission.selectionRule).toBe("long_inactivity_restart");
    expect(mission.restrictToPreviouslyCompleted).toBe(false);
  });

  it("offers a well-matched scenario after three to seven inactive days", () => {
    for (const daysSinceLastSession of [3, 7]) {
      const mission = selectDailyMission(context({ daysSinceLastSession }));
      expect(mission.selectionRule).toBe("short_inactivity_familiar");
      expect(mission.requireZeroDifficultyMismatch).toBe(true);
    }
  });

  it("offers review plus speaking when five items are due and the last session was recent", () => {
    const mission = selectDailyMission(
      context({ dueReviewItemCount: 5, daysSinceLastSession: 1 }),
    );
    expect(mission.selectionRule).toBe("review_then_speak");
    expect(mission.type).toBe("review");
    expect(mission.followUpSpeakingMinutes).toBe(2);
  });

  it("does not offer review when the last session is too old", () => {
    const mission = selectDailyMission(
      context({ dueReviewItemCount: 9, daysSinceLastSession: 3 }),
    );
    expect(mission.selectionRule).toBe("short_inactivity_familiar");
  });

  it("follows up a failed retry with micro speaking", () => {
    const mission = selectDailyMission(
      context({ hasFailedRetryFromLastSession: true, dueReviewItemCount: 4 }),
    );
    expect(mission.selectionRule).toBe("failed_retry_followup");
    expect(mission.type).toBe("micro_speaking");
  });

  it("otherwise recommends the top-ranked scenario", () => {
    const mission = selectDailyMission(context());
    expect(mission.selectionRule).toBe("top_ranked_scenario");
    expect(mission.type).toBe("scenario");
  });

  it("treats a first-ever visit as the ordinary recommendation path", () => {
    const mission = selectDailyMission(
      context({ daysSinceLastSession: undefined }),
    );
    expect(mission.selectionRule).toBe("top_ranked_scenario");
  });

  it("is deterministic for identical context", () => {
    expect(selectDailyMission(context())).toEqual(
      selectDailyMission(context()),
    );
  });
});

describe("missionDurationMinutes", () => {
  it("clamps the preferred duration into five to ten minutes", () => {
    expect(missionDurationMinutes(2, 0)).toBe(5);
    expect(missionDurationMinutes(8, 0)).toBe(8);
    expect(missionDurationMinutes(30, 0)).toBe(10);
  });

  it("halves the target after two dismissals", () => {
    expect(missionDurationMinutes(8, 2)).toBe(4);
  });

  it("floors the shortened target at two minutes", () => {
    expect(missionDurationMinutes(5, 6)).toBe(2);
  });

  it("does not shorten after a single dismissal", () => {
    expect(missionDurationMinutes(8, 1)).toBe(8);
  });

  it("is applied to the selected mission", () => {
    expect(
      selectDailyMission(context({ preferredSessionMinutes: 30 }))
        .estimatedMinutes,
    ).toBe(10);
    expect(
      selectDailyMission(
        context({ preferredSessionMinutes: 8, consecutiveDismissals: 2 }),
      ).estimatedMinutes,
    ).toBe(4);
  });
});
