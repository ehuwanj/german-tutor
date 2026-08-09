import { describe, expect, it } from "vitest";
import {
  applyEvidence,
  decayConfidence,
  effectiveEvidence,
  evidenceBaseWeight,
  masteryBand,
  recomputeMastery,
  resolveTrend,
  seedSkillState,
  shouldDisplayBand,
  type EvidenceApplication,
  type MasteryEstimate,
} from "../src/rules/mastery.js";

const estimate = (
  mastery: number,
  confidence: number,
  evidenceCount = 0,
): MasteryEstimate => ({
  mastery,
  estimateConfidence: confidence,
  evidenceCount,
});

const evidence = (
  overrides: Partial<EvidenceApplication> = {},
): EvidenceApplication => ({
  kind: "spoken_unassisted_success",
  analysisConfidence: 1,
  modality: "speech",
  difficultyMode: "standard",
  isFirstOfKindThisSession: true,
  turnsSincePreviousEvidence: undefined,
  ...overrides,
});

describe("evidenceBaseWeight", () => {
  it("weights unassisted spoken success highest", () => {
    expect(evidenceBaseWeight({ kind: "spoken_unassisted_success" })).toBe(1);
  });

  it("scales hinted success down by hint level", () => {
    expect(
      evidenceBaseWeight({ kind: "spoken_hinted_success", hintLevel: 1 }),
    ).toBe(0.6);
    expect(
      evidenceBaseWeight({ kind: "spoken_hinted_success", hintLevel: 2 }),
    ).toBe(0.35);
    expect(
      evidenceBaseWeight({ kind: "spoken_hinted_success", hintLevel: 3 }),
    ).toBe(0.15);
  });

  it("grades spoken error by occurrence confidence", () => {
    expect(
      evidenceBaseWeight({ kind: "spoken_error", occurrenceConfidence: 0.7 }),
    ).toBe(-0.8);
    expect(
      evidenceBaseWeight({ kind: "spoken_error", occurrenceConfidence: 0.5 }),
    ).toBe(-0.3);
    expect(
      evidenceBaseWeight({ kind: "spoken_error", occurrenceConfidence: 0.49 }),
    ).toBe(0);
  });

  it("zeroes a disputed error regardless of confidence", () => {
    expect(
      evidenceBaseWeight({
        kind: "spoken_error",
        occurrenceConfidence: 0.99,
        disputed: true,
      }),
    ).toBe(0);
  });

  it("weights the remaining kinds per the doc-13 §3.3 table", () => {
    expect(evidenceBaseWeight({ kind: "self_correction" })).toBe(0.5);
    expect(evidenceBaseWeight({ kind: "task_success" })).toBe(0.4);
    expect(evidenceBaseWeight({ kind: "recognition_success" })).toBe(0.15);
  });
});

describe("effectiveEvidence", () => {
  it("multiplies quality, modality, difficulty, and repeat factors", () => {
    const e = effectiveEvidence(
      evidence({
        kind: "recognition_success",
        analysisConfidence: 0.8,
        modality: "text",
        difficultyMode: "hard",
      }),
    );
    expect(e).toBeCloseTo(0.15 * 0.8 * 0.5 * 1.15 * 1, 10);
  });

  it("rejects spoken evidence kinds from text modality", () => {
    expect(effectiveEvidence(evidence({ modality: "text" }))).toBe(0);
    const before = estimate(0.5, 0.4, 3);
    expect(applyEvidence(before, evidence({ modality: "text" }))).toEqual(
      before,
    );
  });

  it("damps repeated same-kind evidence within one session", () => {
    expect(
      effectiveEvidence(evidence({ isFirstOfKindThisSession: false })),
    ).toBeCloseTo(0.4, 10);
  });

  it("clamps into [-1, 1]", () => {
    const e = effectiveEvidence(
      evidence({
        kind: "spoken_error",
        occurrenceConfidence: 0.9,
        difficultyMode: "hard",
      }),
    );
    expect(e).toBeGreaterThanOrEqual(-1);
    expect(
      effectiveEvidence(evidence({ difficultyMode: "hard" })),
    ).toBeLessThanOrEqual(1);
  });
});

describe("applyEvidence", () => {
  it("moves mastery toward 1 for positive evidence, scaled by alpha and distance", () => {
    const next = applyEvidence(estimate(0.5, 0.2), evidence());
    const alpha = 0.1 + 0.3 * (1 - 0.2);
    expect(next.mastery).toBeCloseTo(0.5 + alpha * 1 * (1 - 0.5), 10);
  });

  it("moves mastery toward 0 for negative evidence", () => {
    const next = applyEvidence(
      estimate(0.5, 0.2),
      evidence({ kind: "spoken_error", occurrenceConfidence: 0.9 }),
    );
    expect(next.mastery).toBeLessThan(0.5);
  });

  it("never lets one negative event erase established mastery", () => {
    const next = applyEvidence(
      estimate(0.9, 0.9),
      evidence({ kind: "spoken_error", occurrenceConfidence: 0.95 }),
    );
    expect(next.mastery).toBeGreaterThan(0.7);
  });

  it("moves faster when confidence is low", () => {
    const unsure = applyEvidence(estimate(0.5, 0), evidence()).mastery;
    const settled = applyEvidence(estimate(0.5, 0.95), evidence()).mastery;
    expect(unsure - 0.5).toBeGreaterThan(settled - 0.5);
  });

  it("keeps mastery inside [0.02, 0.98] under repeated evidence", () => {
    let state = estimate(0.5, 0.2);
    for (let i = 0; i < 200; i++) state = applyEvidence(state, evidence());
    expect(state.mastery).toBeLessThanOrEqual(0.98);

    let low = estimate(0.5, 0.2);
    for (let i = 0; i < 200; i++) {
      low = applyEvidence(
        low,
        evidence({ kind: "spoken_error", occurrenceConfidence: 0.9 }),
      );
    }
    expect(low.mastery).toBeGreaterThanOrEqual(0.02);
  });

  it("caps confidence at 0.95 and increments evidence count", () => {
    let state = estimate(0.5, 0.9, 4);
    state = applyEvidence(state, evidence());
    expect(state.estimateConfidence).toBeLessThanOrEqual(0.95);
    expect(state.evidenceCount).toBe(5);
  });

  it("gains less confidence from dependent evidence in the same session", () => {
    const independent = applyEvidence(
      estimate(0.5, 0.2),
      evidence(),
    ).estimateConfidence;
    const dependent = applyEvidence(
      estimate(0.5, 0.2),
      evidence({
        isFirstOfKindThisSession: false,
        turnsSincePreviousEvidence: 1,
      }),
    ).estimateConfidence;
    expect(dependent).toBeLessThan(independent);
  });

  it("treats evidence three or more turns later as independent", () => {
    const gapped = applyEvidence(
      estimate(0.5, 0.2),
      evidence({
        isFirstOfKindThisSession: false,
        turnsSincePreviousEvidence: 3,
      }),
    );
    const adjacent = applyEvidence(
      estimate(0.5, 0.2),
      evidence({
        isFirstOfKindThisSession: false,
        turnsSincePreviousEvidence: 2,
      }),
    );
    expect(gapped.estimateConfidence).toBeGreaterThan(
      adjacent.estimateConfidence,
    );
  });

  it("leaves mastery untouched when the weight is zero", () => {
    const before = estimate(0.5, 0.3, 2);
    const after = applyEvidence(
      before,
      evidence({ kind: "spoken_error", occurrenceConfidence: 0.4 }),
    );
    expect(after.mastery).toBe(before.mastery);
    expect(after.estimateConfidence).toBe(before.estimateConfidence);
    expect(after.evidenceCount).toBe(3);
  });

  it("does not mutate the input state", () => {
    const before = estimate(0.5, 0.2, 1);
    applyEvidence(before, evidence());
    expect(before).toEqual(estimate(0.5, 0.2, 1));
  });
});

describe("recomputeMastery", () => {
  it("reproduces the incremental result from the full evidence chain", () => {
    const chain = [
      evidence(),
      evidence({ kind: "spoken_error", occurrenceConfidence: 0.8 }),
      evidence({ kind: "spoken_hinted_success", hintLevel: 2 }),
      evidence({ kind: "recognition_success" }),
    ];
    let incremental = seedSkillState("insideBand");
    for (const item of chain) incremental = applyEvidence(incremental, item);

    const recomputed = recomputeMastery(seedSkillState("insideBand"), chain);
    expect(recomputed.mastery).toBeCloseTo(incremental.mastery, 12);
    expect(recomputed.estimateConfidence).toBeCloseTo(
      incremental.estimateConfidence,
      12,
    );
    expect(recomputed.evidenceCount).toBe(incremental.evidenceCount);
  });

  it("reverses a disputed contribution when the chain is replayed without it", () => {
    const beforeDisputed = [
      evidence(),
      evidence({ kind: "recognition_success" }),
    ];
    const withDisputed = [
      ...beforeDisputed,
      evidence({
        kind: "spoken_error",
        occurrenceConfidence: 0.9,
        disputed: true,
      }),
    ];
    const seed = seedSkillState("insideBand");
    expect(recomputeMastery(seed, withDisputed).mastery).toBeCloseTo(
      recomputeMastery(seed, beforeDisputed).mastery,
      12,
    );
  });
});

describe("seedSkillState", () => {
  it("seeds by the learner's band relative to the skill band", () => {
    expect(seedSkillState("aboveBand")).toEqual(estimate(0.65, 0.2, 0));
    expect(seedSkillState("insideBand")).toEqual(estimate(0.45, 0.2, 0));
    expect(seedSkillState("belowBand")).toEqual(estimate(0.25, 0.15, 0));
  });
});

describe("decayConfidence", () => {
  it("decays once per full 14 days of inactivity and never touches mastery", () => {
    const before = estimate(0.72, 0.8, 6);
    const after = decayConfidence(before, 30);
    expect(after.mastery).toBe(before.mastery);
    expect(after.estimateConfidence).toBeCloseTo(0.8 * 0.9 * 0.9, 10);
  });

  it("does not decay before a full interval has elapsed", () => {
    expect(decayConfidence(estimate(0.5, 0.8), 13).estimateConfidence).toBe(
      0.8,
    );
  });

  it("floors confidence at 0.15", () => {
    expect(decayConfidence(estimate(0.5, 0.8), 3650).estimateConfidence).toBe(
      0.15,
    );
  });
});

describe("resolveTrend", () => {
  it("reports unknown without a 14-day-old snapshot", () => {
    expect(resolveTrend({ current: estimate(0.6, 0.5, 10) })).toBe("unknown");
  });

  it("reports unknown below three evidence items", () => {
    expect(
      resolveTrend({
        current: estimate(0.6, 0.5, 2),
        masteryAtWindowStart: 0.4,
      }),
    ).toBe("unknown");
  });

  it("classifies improving, declining, and stable by the 0.05 delta", () => {
    const current = estimate(0.6, 0.5, 5);
    expect(resolveTrend({ current, masteryAtWindowStart: 0.55 })).toBe(
      "improving",
    );
    expect(resolveTrend({ current, masteryAtWindowStart: 0.65 })).toBe(
      "declining",
    );
    expect(resolveTrend({ current, masteryAtWindowStart: 0.58 })).toBe(
      "stable",
    );
  });
});

describe("band display", () => {
  it("maps mastery onto the four documented bands", () => {
    expect(masteryBand(0.2)).toBe("needs_practice");
    expect(masteryBand(0.35)).toBe("developing");
    expect(masteryBand(0.6)).toBe("mostly_reliable");
    expect(masteryBand(0.8)).toBe("reliable");
  });

  it("hides the band until confidence and evidence gates are both met", () => {
    expect(shouldDisplayBand(estimate(0.7, 0.39, 5))).toBe(false);
    expect(shouldDisplayBand(estimate(0.7, 0.5, 2))).toBe(false);
    expect(shouldDisplayBand(estimate(0.7, 0.4, 3))).toBe(true);
  });
});
