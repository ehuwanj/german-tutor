import { describe, expect, it } from "vitest";
import {
  applyEffectiveEvidence,
  recomputeMasteryFromEffectiveEvidence,
  seedSkillState,
} from "../src/index.js";

describe("effective evidence replay", () => {
  it("equals incremental application", () => {
    const seed = seedSkillState("insideBand");
    const chain = [
      { effectiveWeight: 0.8, independent: true },
      { effectiveWeight: -0.4, independent: false },
    ];
    const incremental = chain.reduce(
      (state, item) =>
        applyEffectiveEvidence(state, item.effectiveWeight, item.independent),
      seed,
    );
    expect(recomputeMasteryFromEffectiveEvidence(seed, chain)).toEqual(
      incremental,
    );
  });
});
