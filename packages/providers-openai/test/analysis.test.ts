import { describe, expect, it, vi } from "vitest";
import { OpenAiPedagogyAnalysisProvider } from "../src/index.js";
import { rawAnalysisFixture } from "@ai-tutor/application";

function output(value: unknown): Response {
  return Response.json({
    output: [
      { content: [{ type: "output_text", text: JSON.stringify(value) }] },
    ],
  });
}

describe("OpenAI structured analysis adapter", () => {
  it("uses Responses structured outputs with only bounded current-session context", async () => {
    const requests: RequestInit[] = [];
    const fetchImpl = vi.fn(async (_url: unknown, init: unknown) => {
      requests.push(init as RequestInit);
      return output(rawAnalysisFixture("success"));
    });
    const provider = new OpenAiPedagogyAnalysisProvider({
      apiKey: "sk-test-not-real",
      model: "gpt-test-snapshot",
      sessionAnalysisInstructions: "Assess the session.",
      retryAssessmentInstructions: "Assess the retry.",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await provider.analyzeSessionRaw({
      scenarioSessionId: "session-private-id",
      analysisVersion: "p1.0:1:1",
      transcript: [],
      context: {
        scenarioBlock: "housing viewing",
        pendingSemanticCheckKeys: ["check.one"],
        allowedSkillKeys: ["s1", "s2", "s3", "s4", "s5", "must-be-truncated"],
        allowedExpressionKeys: ["e1"],
        targetSummary: "relevant targets only",
      },
    });
    const body = JSON.parse(String(requests[0]?.body));
    expect(body.text.format).toMatchObject({
      type: "json_schema",
      name: "session_analysis",
      strict: true,
    });
    expect(JSON.parse(body.input).allowedSkillKeys).toHaveLength(5);
    expect(String(requests[0]?.body)).not.toContain("session-private-id");
  });

  it("returns malformed output as data for the quarantine pipeline", async () => {
    const provider = new OpenAiPedagogyAnalysisProvider({
      apiKey: "sk-test-not-real",
      model: "gpt-test-snapshot",
      sessionAnalysisInstructions: "x",
      retryAssessmentInstructions: "x",
      fetchImpl: (async () => output("not json")) as typeof fetch,
    });
    await expect(
      provider.analyzeSessionRaw({
        scenarioSessionId: "s",
        analysisVersion: "v",
        transcript: [],
        context: {
          scenarioBlock: "x",
          pendingSemanticCheckKeys: [],
          allowedSkillKeys: [],
          allowedExpressionKeys: [],
          targetSummary: "x",
        },
      }),
    ).resolves.toBe("not json");
  });
});
