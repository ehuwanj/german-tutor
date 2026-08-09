import { describe, expect, it } from "vitest";
import {
  applyVocabularyAttempt,
  hintDependencyRatio,
  type VocabularyAttempt,
  type VocabularyProgress,
} from "../src/rules/vocabulary.js";
import { learningRulesV1 } from "../src/rules/config.js";

const progress = (
  overrides: Partial<VocabularyProgress> = {},
): VocabularyProgress => ({
  stage: "unknown",
  unassistedSuccessSessionIds: [],
  unassistedSuccessDates: [],
  consecutiveSpokenFailures: 0,
  currentHintDependencyLevel: 0,
  ...overrides,
});

const attempt = (
  overrides: Partial<VocabularyAttempt> = {},
): VocabularyAttempt => ({
  kind: "spoken_production_success",
  hintLevel: 0,
  sessionId: "session-1",
  occurredOn: "2026-08-09",
  ...overrides,
});

describe("applyVocabularyAttempt stage ladder", () => {
  it("advances unknown to recognized on first exposure", () => {
    expect(
      applyVocabularyAttempt(progress(), attempt({ kind: "exposure" })).stage,
    ).toBe("recognized");
  });

  it("advances recognized to understood on a recognition success", () => {
    expect(
      applyVocabularyAttempt(
        progress({ stage: "recognized" }),
        attempt({ kind: "recognition_success" }),
      ).stage,
    ).toBe("understood");
  });

  it("advances understood to recalled on a recall success with hint level at most 2", () => {
    expect(
      applyVocabularyAttempt(
        progress({ stage: "understood" }),
        attempt({ kind: "recall_success", hintLevel: 2 }),
      ).stage,
    ).toBe("recalled");
  });

  it("does not advance to recalled when hint level 3 was needed", () => {
    expect(
      applyVocabularyAttempt(
        progress({ stage: "understood" }),
        attempt({ kind: "recall_success", hintLevel: 3 }),
      ).stage,
    ).toBe("understood");
  });

  it("advances recalled to produced on spoken production with hint level at most 1", () => {
    expect(
      applyVocabularyAttempt(
        progress({ stage: "recalled" }),
        attempt({ hintLevel: 1 }),
      ).stage,
    ).toBe("produced");
  });

  it("does not advance to produced when hint level 2 was needed", () => {
    expect(
      applyVocabularyAttempt(
        progress({ stage: "recalled" }),
        attempt({ hintLevel: 2 }),
      ).stage,
    ).toBe("recalled");
  });

  // Invariant 5 in docs/13 §11.
  it("never advances past recalled on recognition evidence alone", () => {
    let state = progress();
    for (let i = 0; i < 20; i++) {
      state = applyVocabularyAttempt(
        state,
        attempt({ kind: "recognition_success" }),
      );
    }
    expect(state.stage).toBe("understood");
  });

  it("advances produced to reliable after two unassisted successes in distinct sessions three days apart", () => {
    let state = progress({ stage: "produced" });
    state = applyVocabularyAttempt(
      state,
      attempt({ sessionId: "session-1", occurredOn: "2026-08-01" }),
    );
    expect(state.stage).toBe("produced");
    state = applyVocabularyAttempt(
      state,
      attempt({ sessionId: "session-2", occurredOn: "2026-08-05" }),
    );
    expect(state.stage).toBe("reliable");
  });

  it("does not reach reliable from two successes in the same session", () => {
    let state = progress({ stage: "produced" });
    state = applyVocabularyAttempt(
      state,
      attempt({ sessionId: "s1", occurredOn: "2026-08-01" }),
    );
    state = applyVocabularyAttempt(
      state,
      attempt({ sessionId: "s1", occurredOn: "2026-08-01" }),
    );
    expect(state.stage).toBe("produced");
  });

  it("does not reach reliable when the successes are less than three days apart", () => {
    let state = progress({ stage: "produced" });
    state = applyVocabularyAttempt(
      state,
      attempt({ sessionId: "s1", occurredOn: "2026-08-01" }),
    );
    state = applyVocabularyAttempt(
      state,
      attempt({ sessionId: "s2", occurredOn: "2026-08-02" }),
    );
    expect(state.stage).toBe("produced");
  });

  it("does not reach reliable when a failure occurred in the last two attempts", () => {
    let state = progress({ stage: "produced" });
    state = applyVocabularyAttempt(
      state,
      attempt({ sessionId: "s1", occurredOn: "2026-08-01" }),
    );
    state = applyVocabularyAttempt(
      state,
      attempt({ kind: "spoken_production_failure" }),
    );
    state = applyVocabularyAttempt(
      state,
      attempt({ sessionId: "s2", occurredOn: "2026-08-05" }),
    );
    expect(state.stage).toBe("produced");
  });
});

describe("applyVocabularyAttempt demotion", () => {
  it("never demotes on a single failure", () => {
    const after = applyVocabularyAttempt(
      progress({ stage: "produced" }),
      attempt({ kind: "spoken_production_failure" }),
    );
    expect(after.stage).toBe("produced");
    expect(after.consecutiveSpokenFailures).toBe(1);
  });

  it("demotes exactly one stage on two consecutive failures", () => {
    let state = progress({ stage: "reliable" });
    state = applyVocabularyAttempt(
      state,
      attempt({ kind: "spoken_production_failure" }),
    );
    state = applyVocabularyAttempt(
      state,
      attempt({ kind: "spoken_production_failure" }),
    );
    expect(state.stage).toBe("produced");
    expect(state.consecutiveSpokenFailures).toBe(0);
  });

  it("floors demotion at understood", () => {
    let state = progress({ stage: "understood" });
    for (let i = 0; i < 10; i++) {
      state = applyVocabularyAttempt(
        state,
        attempt({ kind: "spoken_production_failure" }),
      );
    }
    expect(state.stage).toBe("understood");
  });

  it("resets the failure streak on any success", () => {
    let state = progress({ stage: "produced", consecutiveSpokenFailures: 1 });
    state = applyVocabularyAttempt(state, attempt());
    expect(state.consecutiveSpokenFailures).toBe(0);
  });
});

describe("demotion floor integrity", () => {
  it("names a real stage as the demotion floor", () => {
    // Runtime net for the compile-time fix: if the floor constant is ever
    // re-widened and typo'd, indexOf would return -1 and demotion would fall
    // through to `unknown`.
    expect([
      "unknown",
      "recognized",
      "understood",
      "recalled",
      "produced",
      "reliable",
    ]).toContain(learningRulesV1.vocabulary.demotionFloorStage);
  });

  it("never demotes below the floor from any starting stage", () => {
    for (const stage of [
      "understood",
      "recalled",
      "produced",
      "reliable",
    ] as const) {
      let state = progress({ stage });
      for (let i = 0; i < 12; i++) {
        state = applyVocabularyAttempt(
          state,
          attempt({ kind: "spoken_production_failure" }),
        );
      }
      expect(state.stage).toBe(learningRulesV1.vocabulary.demotionFloorStage);
    }
  });
});

describe("hint dependency", () => {
  it("records the hint level used on a hinted attempt", () => {
    const after = applyVocabularyAttempt(
      progress({ stage: "recalled" }),
      attempt({ hintLevel: 2 }),
    );
    expect(after.currentHintDependencyLevel).toBe(2);
  });

  it("resets to zero after an unassisted success", () => {
    const after = applyVocabularyAttempt(
      progress({ stage: "recalled", currentHintDependencyLevel: 3 }),
      attempt({ hintLevel: 0 }),
    );
    expect(after.currentHintDependencyLevel).toBe(0);
  });

  it("uses the highest hint level across the two most recent attempts", () => {
    let state = applyVocabularyAttempt(
      progress({ stage: "recalled" }),
      attempt({ hintLevel: 3 }),
    );
    state = applyVocabularyAttempt(state, attempt({ hintLevel: 1 }));
    expect(state.currentHintDependencyLevel).toBe(3);
    state = applyVocabularyAttempt(state, attempt({ hintLevel: 1 }));
    expect(state.currentHintDependencyLevel).toBe(1);
  });

  it("does not reset dependency after an exposure", () => {
    const after = applyVocabularyAttempt(
      progress({
        stage: "recalled",
        currentHintDependencyLevel: 3,
        recentHintLevels: [3],
      }),
      attempt({ kind: "exposure", hintLevel: 0 }),
    );
    expect(after.currentHintDependencyLevel).toBe(3);
  });

  it("reports dependency as a ratio of the maximum hint level", () => {
    expect(hintDependencyRatio(0)).toBe(0);
    expect(hintDependencyRatio(3)).toBe(1);
    expect(hintDependencyRatio(2)).toBeCloseTo(2 / 3, 10);
  });
});

describe("purity", () => {
  it("does not mutate the input progress", () => {
    const before = progress({ stage: "produced" });
    const snapshot = structuredClone(before);
    applyVocabularyAttempt(before, attempt());
    expect(before).toEqual(snapshot);
  });
});
