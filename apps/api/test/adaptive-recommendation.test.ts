/**
 * Step 10's central claim: one session changes what the learner receives next.
 *
 * These tests exercise the ranking inputs rather than the database, so the
 * "second session differs from the first" property is asserted deterministically.
 * Before this, both endpoints returned hardcoded constants and the domain ranking
 * built in Step 2 was entirely unused.
 */

import { describe, expect, it } from "vitest";
import { applyReviewResult } from "@ai-tutor/domain";
import {
  buildRecommendations,
  selectMissionForLearner,
  type LearnerRankingState,
  type ScenarioRow,
} from "../src/adaptive-learning.js";

const scenarios: ScenarioRow[] = [
  {
    scenarioKey: "housing.viewing_apartment",
    scenarioVersion: 1,
    title: "看房",
    domain: "housing",
    estimatedMinutes: 8,
    cefrMin: "B1",
    cefrMax: "B2",
    feedbackFocusSkillKeys: ["grammar.verb_preposition.interessieren_fuer"],
  },
  {
    scenarioKey: "workplace.colleague_small_talk",
    scenarioVersion: 1,
    title: "周一寒暄",
    domain: "work",
    estimatedMinutes: 6,
    cefrMin: "B1",
    cefrMax: "B2",
    feedbackFocusSkillKeys: ["fluency.longer_answer"],
  },
];

const state = (
  overrides: Partial<LearnerRankingState> = {},
): LearnerRankingState => ({
  activeGoalDomain: "housing",
  adjacentGoalDomains: [],
  estimatedCefr: "B1",
  preferredSessionMinutes: 8,
  activePatternPriorityBySkillKey: {},
  dueTargetSkillKeys: [],
  unassistedSuccessesLast7Days: 5,
  attemptCountByScenarioKey: {},
  sessionsSinceLastAttemptByScenarioKey: {},
  ...overrides,
});

describe("buildRecommendations", () => {
  it("ranks the active goal domain first for a new learner", () => {
    const items = buildRecommendations(scenarios, state());
    expect(items[0]?.scenarioKey).toBe("housing.viewing_apartment");
  });

  it("emits only documented why-this template keys", () => {
    const documented = new Set([
      "goalRelevance",
      "dueTargetCoverage",
      "weaknessPriority",
      "productionNeed",
      "novelty",
    ]);
    for (const item of buildRecommendations(scenarios, state())) {
      for (const key of item.whyThisTemplateKeys) {
        // The previous hardcoded "scenario.starter" was not a real template key,
        // so no localized copy could ever resolve it (docs/13 §8.1).
        expect(documented).toContain(key);
      }
    }
  });

  it("changes the ranking after a session produces a weak pattern", () => {
    const before = buildRecommendations(scenarios, state());
    const after = buildRecommendations(
      scenarios,
      state({
        activeGoalDomain: "work",
        activePatternPriorityBySkillKey: { "fluency.longer_answer": "high" },
      }),
    );
    expect(before[0]?.scenarioKey).toBe("housing.viewing_apartment");
    expect(after[0]?.scenarioKey).toBe("workplace.colleague_small_talk");
  });

  it("penalizes a scenario the learner just did", () => {
    // Neutral goal domain so repetition is the deciding term. With an exact goal
    // match the 0.30 relevance weight correctly outranks the 0.15 repeat penalty,
    // so a same-domain repeat can still be the right recommendation.
    const neutral = state({ activeGoalDomain: "social" });
    const fresh = buildRecommendations(scenarios, neutral);
    const repeated = buildRecommendations(
      scenarios,
      state({
        activeGoalDomain: "social",
        attemptCountByScenarioKey: { "housing.viewing_apartment": 2 },
        sessionsSinceLastAttemptByScenarioKey: {
          "housing.viewing_apartment": 1,
        },
      }),
    );
    expect(fresh[0]?.scenarioKey).toBe("housing.viewing_apartment");
    expect(repeated[0]?.scenarioKey).toBe("workplace.colleague_small_talk");
  });

  it("keeps a same-domain repeat when goal relevance outweighs the penalty", () => {
    const repeated = buildRecommendations(
      scenarios,
      state({
        attemptCountByScenarioKey: { "housing.viewing_apartment": 2 },
        sessionsSinceLastAttemptByScenarioKey: {
          "housing.viewing_apartment": 1,
        },
      }),
    );
    expect(repeated[0]?.scenarioKey).toBe("housing.viewing_apartment");
  });

  it("raises a scenario that can weave in due review targets", () => {
    const items = buildRecommendations(
      scenarios,
      state({
        activeGoalDomain: "social",
        dueTargetSkillKeys: ["fluency.longer_answer"],
      }),
    );
    expect(items[0]?.scenarioKey).toBe("workplace.colleague_small_talk");
  });

  it("is deterministic for identical state", () => {
    expect(buildRecommendations(scenarios, state())).toEqual(
      buildRecommendations(scenarios, state()),
    );
  });

  it("returns an empty list when no scenarios are active", () => {
    expect(buildRecommendations([], state())).toEqual([]);
  });
});

describe("selectMissionForLearner", () => {
  it("offers a friendly restart after long inactivity without a backlog", () => {
    const mission = selectMissionForLearner(scenarios, state(), {
      daysSinceLastSession: 12,
      dueReviewItemCount: 40,
      hasFailedRetryFromLastSession: false,
      consecutiveDismissals: 0,
      hasCompletedFullSuccessScenario: true,
    });
    expect(mission.selectionRule).toBe("long_inactivity_restart");
    // docs/11 §3 — a returning learner must not be shown accumulated overdue work.
    expect(mission.suppressBacklogCount).toBe(true);
  });

  it("offers review plus speaking when items are due and the learner is active", () => {
    const mission = selectMissionForLearner(scenarios, state(), {
      daysSinceLastSession: 1,
      dueReviewItemCount: 6,
      hasFailedRetryFromLastSession: false,
      consecutiveDismissals: 0,
      hasCompletedFullSuccessScenario: true,
    });
    expect(mission.selectionRule).toBe("review_then_speak");
    expect(mission.type).toBe("review");
  });

  it("follows up a failed retry with micro speaking", () => {
    const mission = selectMissionForLearner(scenarios, state(), {
      daysSinceLastSession: 1,
      dueReviewItemCount: 0,
      hasFailedRetryFromLastSession: true,
      consecutiveDismissals: 0,
      hasCompletedFullSuccessScenario: true,
    });
    expect(mission.selectionRule).toBe("failed_retry_followup");
  });

  it("targets the top-ranked scenario in the ordinary case", () => {
    const mission = selectMissionForLearner(scenarios, state(), {
      daysSinceLastSession: 1,
      dueReviewItemCount: 0,
      hasFailedRetryFromLastSession: false,
      consecutiveDismissals: 0,
      hasCompletedFullSuccessScenario: true,
    });
    expect(mission.selectionRule).toBe("top_ranked_scenario");
    expect(mission.targetKey).toBe("housing.viewing_apartment");
  });

  it("carries the scenario's speaking minimum so the client gate cannot drift", () => {
    const mission = selectMissionForLearner(scenarios, state(), {
      daysSinceLastSession: 1,
      dueReviewItemCount: 0,
      hasFailedRetryFromLastSession: false,
      consecutiveDismissals: 0,
      hasCompletedFullSuccessScenario: true,
    });
    expect(mission.minMeaningfulSpokenTurns).toBeGreaterThan(0);
  });
});

describe("multi-session adaptive loop", () => {
  it("changes review spacing and recommendations across evidence, hints, failures, successes, and a dispute", () => {
    const clock = "2026-08-16T09:00:00.000Z";
    const first = buildRecommendations(
      scenarios,
      state({ activeGoalDomain: "social" }),
    );

    // Session one supplies independent negative evidence for longer answers.
    const afterEvidence = buildRecommendations(
      scenarios,
      state({
        activeGoalDomain: "social",
        activePatternPriorityBySkillKey: { "fluency.longer_answer": "high" },
        dueTargetSkillKeys: ["fluency.longer_answer"],
      }),
    );
    expect(first[0]?.scenarioKey).toBe("housing.viewing_apartment");
    expect(afterEvidence[0]?.scenarioKey).toBe(
      "workplace.colleague_small_talk",
    );

    const initial = {
      reviewItemId: "adaptive-review",
      intervalIndex: 1,
      status: "due" as const,
      consecutiveUnassistedSuccesses: 0,
    };
    const hinted = applyReviewResult(
      initial,
      { outcome: "hinted_success", hintLevelUsed: 1 },
      clock,
    );
    expect(hinted.intervalIndex).toBe(2);
    expect(Date.parse(hinted.dueAt)).toBeGreaterThan(Date.parse(clock));

    const failed = applyReviewResult(
      hinted,
      { outcome: "failure", hintLevelUsed: 0 },
      clock,
    );
    expect(failed.intervalIndex).toBe(0);
    expect(failed.status).toBe("due");

    const successful = applyReviewResult(
      failed,
      { outcome: "unassisted_success", hintLevelUsed: 0 },
      clock,
    );
    expect(successful.intervalIndex).toBe(1);

    // A not-an-error dispute suppresses the pattern from recommendation input;
    // the third session therefore returns to neutral, goal/duration-based ranking.
    const afterDispute = buildRecommendations(
      scenarios,
      state({ activeGoalDomain: "social", dueTargetSkillKeys: [] }),
    );
    expect(afterDispute[0]?.scenarioKey).toBe("housing.viewing_apartment");
  });
});
