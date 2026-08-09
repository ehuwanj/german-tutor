import { describe, expect, it } from "vitest";
import {
  feedbackScore,
  selectFeedbackItems,
  type FeedbackCandidate,
} from "../src/rules/feedback.js";

const candidate = (
  overrides: Partial<FeedbackCandidate> = {},
): FeedbackCandidate => ({
  candidateId: "f1",
  communicationImpact: "hindered",
  patternOccurrenceCount: 0,
  patternDisputeSuppressed: false,
  alignsWithScenarioTargets: false,
  correctionConfidence: 0.9,
  surfacedInLastTwoSessions: false,
  hadInterveningFailure: false,
  ...overrides,
});

describe("feedbackScore", () => {
  it("weights the four documented terms", () => {
    const score = feedbackScore(
      candidate({
        communicationImpact: "blocked",
        patternOccurrenceCount: 4,
        alignsWithScenarioTargets: true,
        correctionConfidence: 1,
      }),
    );
    expect(score).toBeCloseTo(0.35 + 0.25 + 0.2 + 0.2, 10);
  });

  it("scales communication impact by severity", () => {
    const blocked = feedbackScore(
      candidate({ communicationImpact: "blocked" }),
    );
    const hindered = feedbackScore(
      candidate({ communicationImpact: "hindered" }),
    );
    const cosmetic = feedbackScore(
      candidate({ communicationImpact: "cosmetic" }),
    );
    expect(blocked).toBeGreaterThan(hindered);
    expect(hindered).toBeGreaterThan(cosmetic);
  });

  it("caps the recurrence term at four occurrences", () => {
    expect(feedbackScore(candidate({ patternOccurrenceCount: 4 }))).toBeCloseTo(
      feedbackScore(candidate({ patternOccurrenceCount: 40 })),
      10,
    );
  });
});

describe("selectFeedbackItems", () => {
  it("emits at most three items, highest score first", () => {
    const items = selectFeedbackItems(
      [
        candidate({ candidateId: "low", communicationImpact: "cosmetic" }),
        candidate({ candidateId: "high", communicationImpact: "blocked" }),
        candidate({ candidateId: "mid", communicationImpact: "hindered" }),
        candidate({ candidateId: "extra", communicationImpact: "cosmetic" }),
      ],
      { missionType: "scenario" },
    );
    expect(items).toHaveLength(3);
    expect(items[0]?.candidateId).toBe("high");
    expect(items.map((item) => item.rank)).toEqual([1, 2, 3]);
  });

  it("emits a single item for a micro speaking mission", () => {
    const items = selectFeedbackItems(
      [candidate({ candidateId: "a" }), candidate({ candidateId: "b" })],
      { missionType: "micro_speaking" },
    );
    expect(items).toHaveLength(1);
  });

  it("suppresses an item below the confidence floor", () => {
    const items = selectFeedbackItems(
      [candidate({ correctionConfidence: 0.59 })],
      {
        missionType: "scenario",
      },
    );
    expect(items).toHaveLength(0);
  });

  it("keeps an item exactly at the confidence floor", () => {
    const items = selectFeedbackItems(
      [candidate({ correctionConfidence: 0.6 })],
      {
        missionType: "scenario",
      },
    );
    expect(items).toHaveLength(1);
  });

  it("suppresses a dispute-suppressed pattern", () => {
    const items = selectFeedbackItems(
      [candidate({ patternDisputeSuppressed: true })],
      {
        missionType: "scenario",
      },
    );
    expect(items).toHaveLength(0);
  });

  it("suppresses nagging repetition without new evidence", () => {
    const items = selectFeedbackItems(
      [
        candidate({
          surfacedInLastTwoSessions: true,
          hadInterveningFailure: false,
        }),
      ],
      { missionType: "scenario" },
    );
    expect(items).toHaveLength(0);
  });

  it("keeps a repeated item when the learner failed it again", () => {
    const items = selectFeedbackItems(
      [
        candidate({
          surfacedInLastTwoSessions: true,
          hadInterveningFailure: true,
        }),
      ],
      { missionType: "scenario" },
    );
    expect(items).toHaveLength(1);
  });

  it("returns an empty list when every candidate is suppressed", () => {
    expect(
      selectFeedbackItems([candidate({ patternDisputeSuppressed: true })], {
        missionType: "scenario",
      }),
    ).toEqual([]);
  });

  it("breaks ties deterministically by candidate id", () => {
    const items = selectFeedbackItems(
      [candidate({ candidateId: "b" }), candidate({ candidateId: "a" })],
      { missionType: "scenario" },
    );
    expect(items.map((item) => item.candidateId)).toEqual(["a", "b"]);
  });
});
