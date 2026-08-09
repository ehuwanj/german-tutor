import { describe, expect, it } from "vitest";
import {
  applyReviewResult,
  buildReviewItemKey,
  createReviewItemsForSession,
  reviewScore,
  selectDailyReviewQueue,
  type QueueCandidate,
  type ReviewItemSnapshot,
  type SessionReviewSources,
} from "../src/rules/review.js";

const NOW = "2026-08-09T09:00:00.000Z";

const item = (
  overrides: Partial<ReviewItemSnapshot> = {},
): ReviewItemSnapshot => ({
  reviewItemId: "review-1",
  intervalIndex: 1,
  status: "due",
  consecutiveUnassistedSuccesses: 0,
  ...overrides,
});

const candidate = (
  overrides: Partial<QueueCandidate> = {},
): QueueCandidate => ({
  reviewItemId: "review-1",
  daysOverdue: 0,
  intervalDays: 3,
  weaknessPriority: "medium",
  matchesActiveGoalDomain: false,
  currentHintDependencyLevel: 0,
  crossScenarioUtility: 0,
  ...overrides,
});

describe("createReviewItemsForSession", () => {
  const sources = (
    overrides: Partial<SessionReviewSources> = {},
  ): SessionReviewSources => ({
    touchedPatterns: [],
    acceptedExpressionIds: [],
    skillIdsWithNegativeEvidence: [],
    failedRetryTargetId: undefined,
    ...overrides,
  });

  it("creates a correction_rebuild item per candidate or active pattern", () => {
    const items = createReviewItemsForSession(
      sources({
        touchedPatterns: [
          { patternId: "p1", status: "candidate" },
          { patternId: "p2", status: "active" },
        ],
      }),
      NOW,
    );
    expect(items).toHaveLength(2);
    expect(
      items.every((created) => created.reviewType === "correction_rebuild"),
    ).toBe(true);
  });

  it("ignores improving and resolved patterns", () => {
    const items = createReviewItemsForSession(
      sources({
        touchedPatterns: [
          { patternId: "p1", status: "improving" },
          { patternId: "p2", status: "resolved" },
        ],
      }),
      NOW,
    );
    expect(items).toHaveLength(0);
  });

  it("creates recall items for accepted expressions and mini_roleplay for weak skills", () => {
    const items = createReviewItemsForSession(
      sources({
        acceptedExpressionIds: ["v1"],
        skillIdsWithNegativeEvidence: ["s1"],
      }),
      NOW,
    );
    expect(items.map((created) => created.reviewType)).toEqual([
      "recall_from_intent",
      "mini_roleplay",
    ]);
  });

  it("creates a same-day spoken_production item for a failed retry", () => {
    const [created] = createReviewItemsForSession(
      sources({ failedRetryTargetId: "s9" }),
      NOW,
    );
    expect(created?.reviewType).toBe("spoken_production");
    expect(created?.intervalIndex).toBe(0);
    expect(created?.dueAt).toBe(NOW);
  });

  it("creates at most one item per source target", () => {
    const items = createReviewItemsForSession(
      sources({
        touchedPatterns: [
          { patternId: "p1", status: "active" },
          { patternId: "p1", status: "active" },
        ],
      }),
      NOW,
    );
    expect(items).toHaveLength(1);
  });

  it("keys items idempotently on source and rules version", () => {
    expect(buildReviewItemKey("user-1", "error_pattern", "p1")).toBe(
      "user-1|error_pattern|p1|1",
    );
  });
});

describe("applyReviewResult ladder", () => {
  it("advances one step on unassisted success", () => {
    const next = applyReviewResult(
      item({ intervalIndex: 1 }),
      { outcome: "unassisted_success", hintLevelUsed: 0 },
      NOW,
    );
    expect(next.intervalIndex).toBe(2);
  });

  it("advances but shortens the interval after hint level 1", () => {
    const unassisted = applyReviewResult(
      item({ intervalIndex: 1 }),
      { outcome: "unassisted_success", hintLevelUsed: 0 },
      NOW,
    );
    const hinted = applyReviewResult(
      item({ intervalIndex: 1 }),
      { outcome: "hinted_success", hintLevelUsed: 1 },
      NOW,
    );
    expect(hinted.intervalIndex).toBe(2);
    expect(Date.parse(hinted.dueAt)).toBeLessThan(Date.parse(unassisted.dueAt));
  });

  it("holds the index for hint levels 2 and 3", () => {
    for (const hintLevelUsed of [2, 3] as const) {
      const next = applyReviewResult(
        item({ intervalIndex: 2 }),
        { outcome: "hinted_success", hintLevelUsed },
        NOW,
      );
      expect(next.intervalIndex).toBe(2);
    }
  });

  it("drops two steps and schedules tomorrow on failure", () => {
    const next = applyReviewResult(
      item({ intervalIndex: 4 }),
      { outcome: "failure", hintLevelUsed: 3 },
      NOW,
    );
    expect(next.intervalIndex).toBe(2);
    expect(next.dueAt).toBe("2026-08-10T09:00:00.000Z");
  });

  it("floors the index at zero on repeated failure", () => {
    const next = applyReviewResult(
      item({ intervalIndex: 1 }),
      { outcome: "failure", hintLevelUsed: 3 },
      NOW,
    );
    expect(next.intervalIndex).toBe(0);
  });

  it("caps the index at the top of the ladder", () => {
    const next = applyReviewResult(
      item({ intervalIndex: 5 }),
      { outcome: "unassisted_success", hintLevelUsed: 0 },
      NOW,
    );
    expect(next.intervalIndex).toBe(5);
  });

  it("retires after two consecutive unassisted successes at the top index", () => {
    let state = item({ intervalIndex: 5, consecutiveUnassistedSuccesses: 1 });
    state = applyReviewResult(
      state,
      { outcome: "unassisted_success", hintLevelUsed: 0 },
      NOW,
    );
    expect(state.status).toBe("retired");
  });

  it("does not retire below the top index", () => {
    const next = applyReviewResult(
      item({ intervalIndex: 4, consecutiveUnassistedSuccesses: 1 }),
      { outcome: "unassisted_success", hintLevelUsed: 0 },
      NOW,
    );
    expect(next.status).not.toBe("retired");
  });

  it("resets the success streak on failure", () => {
    const next = applyReviewResult(
      item({ intervalIndex: 5, consecutiveUnassistedSuccesses: 1 }),
      { outcome: "failure", hintLevelUsed: 3 },
      NOW,
    );
    expect(next.consecutiveUnassistedSuccesses).toBe(0);
  });

  it("applies jitter within plus or minus 20 percent", () => {
    for (const reviewItemId of ["a", "b", "c", "d", "e", "f"]) {
      const next = applyReviewResult(
        item({ reviewItemId, intervalIndex: 3 }),
        { outcome: "unassisted_success", hintLevelUsed: 0 },
        NOW,
      );
      const days = (Date.parse(next.dueAt) - Date.parse(NOW)) / 86_400_000;
      expect(days).toBeGreaterThanOrEqual(14 * 0.8 - 1e-9);
      expect(days).toBeLessThanOrEqual(14 * 1.2 + 1e-9);
    }
  });

  it("is deterministic and reproducible in tests", () => {
    const first = applyReviewResult(
      item(),
      { outcome: "unassisted_success", hintLevelUsed: 0 },
      NOW,
    );
    const second = applyReviewResult(
      item(),
      { outcome: "unassisted_success", hintLevelUsed: 0 },
      NOW,
    );
    expect(first.dueAt).toBe(second.dueAt);
  });

  it("gives different items different jitter", () => {
    const a = applyReviewResult(
      item({ reviewItemId: "aaa" }),
      { outcome: "unassisted_success", hintLevelUsed: 0 },
      NOW,
    );
    const b = applyReviewResult(
      item({ reviewItemId: "zzz" }),
      { outcome: "unassisted_success", hintLevelUsed: 0 },
      NOW,
    );
    expect(a.dueAt).not.toBe(b.dueAt);
  });
});

describe("reviewScore", () => {
  it("scores an unremarkable item at the medium-priority baseline", () => {
    expect(reviewScore(candidate())).toBeCloseTo(0.25 * 0.6, 10);
  });

  it("clamps the overdue ratio at one", () => {
    expect(
      reviewScore(candidate({ daysOverdue: 30, intervalDays: 3 })),
    ).toBeCloseTo(0.35 + 0.25 * 0.6, 10);
  });

  it("adds goal relevance, hint dependency, and cross-scenario utility", () => {
    const score = reviewScore(
      candidate({
        weaknessPriority: "high",
        matchesActiveGoalDomain: true,
        currentHintDependencyLevel: 3,
        crossScenarioUtility: 1,
      }),
    );
    expect(score).toBeCloseTo(0.25 + 0.2 + 0.1 + 0.1, 10);
  });

  it("treats a zero interval as fully overdue rather than dividing by zero", () => {
    expect(
      Number.isFinite(
        reviewScore(candidate({ daysOverdue: 1, intervalDays: 0 })),
      ),
    ).toBe(true);
  });
});

describe("selectDailyReviewQueue", () => {
  it("caps the queue at twelve items", () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      candidate({ reviewItemId: `r${i}` }),
    );
    expect(selectDailyReviewQueue(many)).toHaveLength(12);
  });

  it("orders by score, highest first", () => {
    const queue = selectDailyReviewQueue([
      candidate({ reviewItemId: "low", weaknessPriority: "low" }),
      candidate({
        reviewItemId: "high",
        weaknessPriority: "high",
        daysOverdue: 10,
      }),
    ]);
    expect(queue[0]?.reviewItemId).toBe("high");
  });

  it("breaks ties deterministically by item id", () => {
    const queue = selectDailyReviewQueue([
      candidate({ reviewItemId: "b" }),
      candidate({ reviewItemId: "a" }),
    ]);
    expect(queue.map((entry) => entry.reviewItemId)).toEqual(["a", "b"]);
  });

  it("returns an empty queue for no candidates", () => {
    expect(selectDailyReviewQueue([])).toEqual([]);
  });
});
