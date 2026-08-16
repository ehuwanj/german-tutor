import { describe, expect, it } from "vitest";
import type {
  NormalizedUtteranceContract,
  SessionAnalysis,
} from "@ai-tutor/contracts";
import {
  InProcessTaskPort,
  rawAnalysisFixture,
  validateSessionAnalysis,
} from "../src/index.js";

const transcript: NormalizedUtteranceContract[] = Array.from(
  { length: 9 },
  (_, index) => ({
    role: index === 0 ? "tutor" : "learner",
    modality: "speech",
    transcript:
      index === 3
        ? "Wie hoch ist die Warmmiete genau?"
        : index === 5
          ? "Ich interessiere diese Wohnung."
          : index === 7
            ? "Ab wann kann ich in die Wohnung wohnen? Ab wann wäre die Wohnung verfügbar?"
            : "Ja, das passt für mich.",
    speechMs: 1_800,
    isFinal: true,
    occurredAt: "2026-08-15T10:00:00.000Z",
    sourceTrust: "server_observed",
  }),
);

const context = {
  transcript,
  allowedSkillKeys: new Set([
    "communication.ask_clarification",
    "grammar.verb_preposition.interessieren_fuer",
    "grammar.case.dative.prepositions",
    "domain.housing.viewing",
  ]),
  allowedExpressionKeys: new Set(["expr.ich_interessiere_mich_fuer"]),
  pendingSemanticCheckKeys: new Set(["expressed_interest", "asked_next_step"]),
};

describe("session analysis validation pipeline", () => {
  it("quarantines invalid JSON and invalid schema output", () => {
    expect(validateSessionAnalysis("{bad", context)).toMatchObject({
      accepted: false,
      quarantined: [{ stage: "parse", reason: "invalid_json" }],
    });
    expect(
      validateSessionAnalysis(rawAnalysisFixture("invalid_output"), context),
    ).toMatchObject({
      accepted: false,
      quarantined: [{ stage: "parse", reason: "schema_invalid" }],
    });
  });

  it("drops invented references instead of letting them reach learner state", () => {
    const raw = rawAnalysisFixture("success") as SessionAnalysis;
    const firstEvidence = raw.skillEvidence[0];
    if (!firstEvidence) throw new Error("fixture has no skill evidence");
    firstEvidence.skillKey = "invented.skill";
    raw.retryTask.targetExpressionKey = "invented.expression";
    const result = validateSessionAnalysis(raw, context);
    expect(result.accepted).toBe(true);
    if (!result.accepted) return;
    expect(
      result.analysis.skillEvidence.some(
        (item) => item.skillKey === "invented.skill",
      ),
    ).toBe(false);
    expect(result.analysis.retryTask.targetExpressionKey).toBeNull();
    expect(
      result.quarantined.filter((item) => item.stage === "referential"),
    ).toHaveLength(2);
  });

  it("quarantines ungrounded quotes and private derived data", () => {
    expect(
      validateSessionAnalysis(rawAnalysisFixture("ungrounded"), context),
    ).toMatchObject({
      accepted: false,
      quarantined: expect.arrayContaining([
        expect.objectContaining({ stage: "grounding" }),
      ]),
    });
    expect(
      validateSessionAnalysis(rawAnalysisFixture("privacy_violation"), context),
    ).toMatchObject({
      accepted: false,
      quarantined: expect.arrayContaining([
        expect.objectContaining({ stage: "privacy" }),
      ]),
    });
  });

  it("keeps low-confidence occurrences at zero weight and suppresses weak feedback", () => {
    const raw = rawAnalysisFixture("success") as SessionAnalysis;
    const firstOccurrence = raw.errorOccurrences[0];
    const firstFeedback = raw.feedbackItems[0];
    if (!firstOccurrence || !firstFeedback)
      throw new Error("fixture is incomplete");
    firstOccurrence.confidence = 0.49;
    firstFeedback.confidence = 0.59;
    const result = validateSessionAnalysis(raw, context);
    expect(result.accepted).toBe(true);
    if (!result.accepted) return;
    expect(result.analysis.errorOccurrences[0]?.confidence).toBe(0);
    expect(result.analysis.feedbackItems).toHaveLength(1);
  });
});

describe("in-process task adapter", () => {
  it("coalesces concurrent and completed duplicate delivery", async () => {
    let deliveries = 0;
    const tasks = new InProcessTaskPort({
      "session-analysis": async () => {
        deliveries += 1;
        await Promise.resolve();
      },
    });
    const task = {
      name: "session-analysis",
      payload: {},
      idempotencyKey: "session:p1.0:1:1",
    };
    await Promise.all([tasks.enqueue(task), tasks.enqueue(task)]);
    await tasks.enqueue(task);
    expect(deliveries).toBe(1);
  });

  it("allows a failed task to be retried", async () => {
    let deliveries = 0;
    const tasks = new InProcessTaskPort({
      "session-analysis": async () => {
        deliveries += 1;
        if (deliveries === 1) throw new Error("retry");
      },
    });
    const task = {
      name: "session-analysis",
      payload: {},
      idempotencyKey: "session:p1.0:1:1",
    };
    await expect(tasks.enqueue(task)).rejects.toThrow("retry");
    await tasks.enqueue(task);
    expect(deliveries).toBe(2);
  });
});
