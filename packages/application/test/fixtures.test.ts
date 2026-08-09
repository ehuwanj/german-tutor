import { describe, expect, it } from "vitest";
import { SessionAnalysisSchema } from "@ai-tutor/contracts";
import {
  FakePedagogyAnalysisProvider,
  rawAnalysisFixture,
  type FakeAnalysisFixture,
} from "../src/index.js";

const input = {
  scenarioSessionId: "s1",
  analysisVersion: "p1.0:1:1",
  transcript: [],
};

describe("invalid_output fixture", () => {
  // The point of this fixture is the validation pipeline in docs/14 §6: a model
  // that returns well-formed transport but a schema-violating body. Throwing a
  // ProviderError instead would exercise the transport path and leave the
  // parse/quarantine path untested.
  it("resolves rather than rejecting, so the parse stage is reached", async () => {
    const provider = new FakePedagogyAnalysisProvider("invalid_output");
    await expect(provider.analyzeSessionRaw(input)).resolves.toBeTypeOf(
      "object",
    );
  });

  it("produces a body that fails schema validation", async () => {
    const raw = await new FakePedagogyAnalysisProvider(
      "invalid_output",
    ).analyzeSessionRaw(input);
    expect(SessionAnalysisSchema.safeParse(raw).success).toBe(false);
  });

  it("violates a documented policy bound rather than being random garbage", () => {
    const raw = rawAnalysisFixture("invalid_output") as {
      feedbackItems: unknown[];
    };
    // docs/14 §4.2 caps feedback at three items; exceeding it is the realistic
    // model failure the policy check must catch.
    expect(raw.feedbackItems.length).toBeGreaterThan(3);
  });

  it("still rejects through the validating entry point", async () => {
    await expect(
      new FakePedagogyAnalysisProvider("invalid_output").analyzeSession(input),
    ).rejects.toThrow();
  });
});

describe("ungrounded fixture", () => {
  it("quotes a turn index absent from the transcript", async () => {
    const raw = (await new FakePedagogyAnalysisProvider(
      "ungrounded",
    ).analyzeSessionRaw(input)) as { strength: { sourceTurnIndex: number } };
    // Schema-valid but not grounded: this is what stage 3 of docs/14 §6 exists
    // to quarantine, and it must pass the parse stage to get there.
    expect(SessionAnalysisSchema.safeParse(raw).success).toBe(true);
    expect(raw.strength.sourceTurnIndex).toBeGreaterThan(90);
  });
});

describe("privacy_violation fixture", () => {
  it("carries a deny-pattern value that must be quarantined", async () => {
    const raw = (await new FakePedagogyAnalysisProvider(
      "privacy_violation",
    ).analyzeSessionRaw(input)) as { notes: string | null };
    expect(SessionAnalysisSchema.safeParse(raw).success).toBe(true);
    expect(raw.notes ?? "").toMatch(/\b\d{5}\b/u);
  });
});

describe("success fixture drives the learning loop", () => {
  it("carries evidence, occurrences, and feedback so downstream steps have data", async () => {
    const analysis = await new FakePedagogyAnalysisProvider(
      "success",
    ).analyzeSession(input);
    expect(analysis.errorOccurrences.length).toBeGreaterThan(0);
    expect(analysis.feedbackItems.length).toBeGreaterThan(0);
    expect(analysis.skillEvidence.length).toBeGreaterThan(0);
    expect(analysis.expressionCandidates.length).toBeGreaterThan(0);
  });

  it("keeps feedback ranks contiguous from one", async () => {
    const analysis = await new FakePedagogyAnalysisProvider(
      "success",
    ).analyzeSession(input);
    expect(analysis.feedbackItems.map((item) => item.rank)).toEqual([1, 2]);
  });

  it("links every feedback item to a real occurrence index", async () => {
    const analysis = await new FakePedagogyAnalysisProvider(
      "success",
    ).analyzeSession(input);
    for (const item of analysis.feedbackItems) {
      if (item.relatedOccurrenceIndex === null) continue;
      expect(
        analysis.errorOccurrences[item.relatedOccurrenceIndex],
      ).toBeDefined();
    }
  });
});

describe("partial fixture models unmet objectives", () => {
  it("differs from success by more than the taskSuccess string", async () => {
    const partial = await new FakePedagogyAnalysisProvider(
      "partial",
    ).analyzeSession(input);
    const success = await new FakePedagogyAnalysisProvider(
      "success",
    ).analyzeSession(input);

    expect(partial.taskSuccess).toBe("partial");
    expect(partial.satisfiedSemanticChecks.length).toBeLessThan(
      success.satisfiedSemanticChecks.length,
    );
  });

  it("still emits exactly one strength and one retry task", async () => {
    const partial = await new FakePedagogyAnalysisProvider(
      "partial",
    ).analyzeSession(input);
    expect(partial.strength.quoteDe.length).toBeGreaterThan(0);
    expect(partial.retryTask.promptZh.length).toBeGreaterThan(0);
  });
});

describe("determinism", () => {
  // `provider_failure` is excluded by type: it has no raw body to return.
  const fixtures: Exclude<FakeAnalysisFixture, "provider_failure">[] = [
    "success",
    "partial",
    "invalid_output",
    "ungrounded",
    "privacy_violation",
  ];

  it.each(fixtures)("returns identical output on repeat for %s", (fixture) => {
    expect(rawAnalysisFixture(fixture)).toEqual(rawAnalysisFixture(fixture));
  });

  it("does not let a caller mutate a shared fixture", () => {
    const first = rawAnalysisFixture("success") as { feedbackItems: unknown[] };
    first.feedbackItems.push({});
    const second = rawAnalysisFixture("success") as {
      feedbackItems: unknown[];
    };
    expect(second.feedbackItems.length).toBe(2);
  });
});
