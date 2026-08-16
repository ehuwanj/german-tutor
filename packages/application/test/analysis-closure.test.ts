import { describe, expect, it, vi } from "vitest";
import {
  FakePedagogyAnalysisProvider,
  AnalysisClosureService,
} from "../src/index.js";

const input = {
  scenarioSessionId: "session-1",
  analysisVersion: "p1.0:1:1",
  transcript: Array.from({ length: 100 }, (_, index) => ({
    role: (index === 0 ? "tutor" : "learner") as "tutor" | "learner",
    modality: "speech" as const,
    transcript:
      index === 3
        ? "Wie hoch ist die Warmmiete genau?"
        : index === 5
          ? "Ich interessiere diese Wohnung."
          : index === 7
            ? "Ab wann kann ich in die Wohnung wohnen? Ab wann wäre die Wohnung verfügbar?"
            : "Das passt für mich.",
    speechMs: 1_800,
    isFinal: true,
    occurredAt: "2026-08-15T10:00:00.000Z",
    sourceTrust: "server_observed" as const,
  })),
};
const validation = {
  transcript: input.transcript,
  allowedSkillKeys: new Set([
    "communication.ask_clarification",
    "grammar.verb_preposition.interessieren_fuer",
    "grammar.case.dative.prepositions",
    "domain.housing.viewing",
  ]),
  allowedExpressionKeys: new Set(["expr.ich_interessiere_mich_fuer"]),
  pendingSemanticCheckKeys: new Set(["expressed_interest", "asked_next_step"]),
};

describe("analysis closure", () => {
  it("never invokes the learner-state commit after quarantine", async () => {
    const commit = vi.fn(async () => ({ applied: true }));
    const save = vi.fn(async () => undefined);
    const service = new AnalysisClosureService(
      new FakePedagogyAnalysisProvider("privacy_violation"),
      { save },
      { commit },
    );
    await expect(service.execute(input, validation)).resolves.toMatchObject({
      status: "quarantined",
    });
    expect(save).toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  });

  it("passes only validated analysis to the transactional commit port", async () => {
    const commit = vi.fn(async () => ({ applied: true }));
    const service = new AnalysisClosureService(
      new FakePedagogyAnalysisProvider("success"),
      { save: async () => undefined },
      { commit },
    );
    await expect(service.execute(input, validation)).resolves.toEqual({
      applied: true,
      status: "committed",
    });
    expect(commit).toHaveBeenCalledTimes(1);
  });
});
