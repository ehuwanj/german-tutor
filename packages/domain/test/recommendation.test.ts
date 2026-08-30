import { describe, expect, it } from "vitest";
import {
  rankScenarios,
  scoreScenario,
  whyThisTemplateKeys,
  type ScenarioCandidate,
} from "../src/rules/recommendation.js";

const neutral = (
  overrides: Partial<ScenarioCandidate> = {},
): ScenarioCandidate => ({
  scenarioKey: "housing.viewing_apartment",
  domain: "housing",
  // Single-band so the baseline candidate carries no difficulty signal. A B1–B2
  // scenario has a B1.5 midpoint and therefore a real mismatch for a B1 learner.
  cefrMin: "B1",
  cefrMax: "B1",
  estimatedMinutes: 8,
  feedbackFocusSkillKeys: [],
  weavableDueTargetCount: 0,
  activeGoalDomain: "work",
  adjacentGoalDomains: [],
  activePatternPriorityBySkillKey: {},
  unassistedSuccessesLast7Days: 10,
  attemptCount: 2,
  sessionsSinceLastAttempt: undefined,
  dueTargetSampleSize: 0,
  estimatedCefr: "B1",
  preferredSessionMinutes: 8,
  ...overrides,
});

describe("scoreScenario terms", () => {
  it("scores a fully neutral candidate at zero", () => {
    expect(scoreScenario(neutral()).score).toBeCloseTo(0, 10);
  });

  it("awards full goal relevance on an exact domain match", () => {
    const { contributions } = scoreScenario(
      neutral({ activeGoalDomain: "housing" }),
    );
    expect(contributions.goalRelevance).toBeCloseTo(0.3, 10);
  });

  it("awards half goal relevance on an adjacent domain", () => {
    const { contributions } = scoreScenario(
      neutral({ activeGoalDomain: "work", adjacentGoalDomains: ["housing"] }),
    );
    expect(contributions.goalRelevance).toBeCloseTo(0.15, 10);
  });

  it("scores due-target coverage as a share of the sampled targets", () => {
    const { contributions } = scoreScenario(
      neutral({ weavableDueTargetCount: 2, dueTargetSampleSize: 4 }),
    );
    expect(contributions.dueTargetCoverage).toBeCloseTo(0.25 * 0.5, 10);
  });

  it("takes the strongest matching active pattern priority", () => {
    const { contributions } = scoreScenario(
      neutral({
        feedbackFocusSkillKeys: ["a", "b"],
        activePatternPriorityBySkillKey: { a: "low", b: "high" },
      }),
    );
    expect(contributions.weaknessPriority).toBeCloseTo(0.2, 10);
  });

  it("ignores patterns outside the scenario focus hints", () => {
    const { contributions } = scoreScenario(
      neutral({
        feedbackFocusSkillKeys: ["a"],
        activePatternPriorityBySkillKey: { z: "high" },
      }),
    );
    expect(contributions.weaknessPriority).toBe(0);
  });

  it("raises production need when the learner has spoken little", () => {
    const { contributions } = scoreScenario(
      neutral({ unassistedSuccessesLast7Days: 0 }),
    );
    expect(contributions.productionNeed).toBeCloseTo(0.1, 10);
  });

  it("clamps production need at zero once the target is exceeded", () => {
    const { contributions } = scoreScenario(
      neutral({ unassistedSuccessesLast7Days: 40 }),
    );
    expect(contributions.productionNeed).toBe(0);
  });

  it("scores novelty by attempt count", () => {
    expect(
      scoreScenario(neutral({ attemptCount: 0 })).contributions.novelty,
    ).toBeCloseTo(0.1, 10);
    expect(
      scoreScenario(neutral({ attemptCount: 1 })).contributions.novelty,
    ).toBeCloseTo(0.05, 10);
    expect(
      scoreScenario(neutral({ attemptCount: 5 })).contributions.novelty,
    ).toBe(0);
  });

  it("penalizes a scenario repeated within the last three sessions", () => {
    const { contributions } = scoreScenario(
      neutral({ sessionsSinceLastAttempt: 2 }),
    );
    expect(contributions.repetitionPenalty).toBeCloseTo(-0.15, 10);
  });

  it("penalizes less for a repeat within seven sessions", () => {
    const { contributions } = scoreScenario(
      neutral({ sessionsSinceLastAttempt: 6 }),
    );
    expect(contributions.repetitionPenalty).toBeCloseTo(-0.075, 10);
  });

  it("does not penalize an older repeat", () => {
    expect(
      scoreScenario(neutral({ sessionsSinceLastAttempt: 9 })).contributions
        .repetitionPenalty,
    ).toBe(0);
  });

  it("penalizes a difficulty mismatch by band distance", () => {
    const { contributions } = scoreScenario(
      neutral({ cefrMin: "A1", cefrMax: "A1", estimatedCefr: "C1" }),
    );
    expect(contributions.difficultyMismatch).toBeCloseTo(-0.2, 10);
  });

  it("does not penalize a scenario centred on the learner's band", () => {
    const { contributions } = scoreScenario(
      neutral({ cefrMin: "B1", cefrMax: "B1", estimatedCefr: "B1" }),
    );
    expect(contributions.difficultyMismatch).toBe(0);
  });

  it("penalizes a duration mismatch relative to the preferred length", () => {
    const { contributions } = scoreScenario(
      neutral({ estimatedMinutes: 16, preferredSessionMinutes: 8 }),
    );
    expect(contributions.durationMismatch).toBeCloseTo(-0.1, 10);
  });

  it("treats an unknown estimated CEFR as no difficulty signal", () => {
    const { contributions } = scoreScenario(
      neutral({ estimatedCefr: "unknown" }),
    );
    expect(contributions.difficultyMismatch).toBe(0);
  });
});

describe("empty-state behaviour", () => {
  // docs/13 §8 — a brand new learner should fall back to goal fit and duration fit
  // with no special-case code.
  it("ranks by goal and duration fit when there is no learning evidence", () => {
    const ranked = rankScenarios([
      neutral({
        scenarioKey: "workplace.colleague_small_talk",
        domain: "work",
        activeGoalDomain: "work",
        attemptCount: 0,
        preferredSessionMinutes: 8,
        estimatedMinutes: 8,
      }),
      neutral({
        scenarioKey: "housing.viewing_apartment",
        domain: "housing",
        activeGoalDomain: "work",
        attemptCount: 0,
      }),
    ]);
    expect(ranked[0]?.scenarioKey).toBe("workplace.colleague_small_talk");
  });
});

describe("rankScenarios tie-breaks", () => {
  it("breaks a score tie toward the higher novelty", () => {
    // Both total 0: "fresh" earns +0.1 novelty and pays -0.1 duration mismatch,
    // "seen" earns and pays nothing.
    const ranked = rankScenarios([
      neutral({ scenarioKey: "seen", attemptCount: 2, estimatedMinutes: 8 }),
      neutral({ scenarioKey: "fresh", attemptCount: 0, estimatedMinutes: 16 }),
    ]);
    expect(ranked[0]?.score).toBeCloseTo(ranked[1]?.score ?? NaN, 10);
    expect(ranked[0]?.scenarioKey).toBe("fresh");
  });

  it("breaks a genuine tie toward the shorter scenario", () => {
    // Equal duration mismatch either side of the preferred length, so scores tie.
    const ranked = rankScenarios([
      neutral({
        scenarioKey: "longer",
        estimatedMinutes: 10,
        preferredSessionMinutes: 8,
      }),
      neutral({
        scenarioKey: "shorter",
        estimatedMinutes: 6,
        preferredSessionMinutes: 8,
      }),
    ]);
    expect(ranked[0]?.score).toBeCloseTo(ranked[1]?.score ?? NaN, 10);
    expect(ranked[0]?.scenarioKey).toBe("shorter");
  });

  it("orders identical candidates deterministically by key", () => {
    const keys = rankScenarios([
      neutral({ scenarioKey: "b" }),
      neutral({ scenarioKey: "a" }),
    ]).map((entry) => entry.scenarioKey);
    expect(keys).toEqual(["a", "b"]);
  });

  it("prefers the never-attempted scenario when everything else matches", () => {
    const ranked = rankScenarios([
      neutral({ scenarioKey: "attempted", attemptCount: 1 }),
      neutral({ scenarioKey: "new", attemptCount: 0 }),
    ]);
    expect(ranked[0]?.scenarioKey).toBe("new");
  });

  it("returns an empty list for no candidates", () => {
    expect(rankScenarios([])).toEqual([]);
  });
});

describe("whyThisTemplateKeys", () => {
  it("names the two highest positive contributors", () => {
    const { contributions } = scoreScenario(
      neutral({
        activeGoalDomain: "housing",
        weavableDueTargetCount: 5,
        dueTargetSampleSize: 5,
        attemptCount: 0,
      }),
    );
    expect(whyThisTemplateKeys(contributions)).toEqual([
      "goalRelevance",
      "dueTargetCoverage",
    ]);
  });

  it("never names a penalty term", () => {
    const { contributions } = scoreScenario(
      neutral({
        sessionsSinceLastAttempt: 1,
        cefrMin: "A1",
        cefrMax: "A1",
        estimatedCefr: "C1",
      }),
    );
    expect(whyThisTemplateKeys(contributions)).not.toContain(
      "repetitionPenalty",
    );
    expect(whyThisTemplateKeys(contributions)).not.toContain(
      "difficultyMismatch",
    );
  });

  it("returns nothing when no positive term contributed", () => {
    expect(whyThisTemplateKeys(scoreScenario(neutral()).contributions)).toEqual(
      [],
    );
  });
});
