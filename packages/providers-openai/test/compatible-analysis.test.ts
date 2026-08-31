import { rawAnalysisFixture } from "@ai-tutor/application";
import { describe, expect, it, vi } from "vitest";
import { CompatiblePedagogyAnalysisProvider } from "../src/index.js";

describe("OpenAI-compatible analysis adapter", () => {
  it("uses Chat Completions JSON mode and bounded provider-neutral context", async () => {
    const requests: { url: string; init: RequestInit }[] = [];
    const fetchImpl = vi.fn(async (url: unknown, init: unknown) => {
      requests.push({ url: String(url), init: init as RequestInit });
      return Response.json({
        choices: [
          {
            message: { content: JSON.stringify(rawAnalysisFixture("success")) },
          },
        ],
      });
    });
    const provider = new CompatiblePedagogyAnalysisProvider({
      apiKey: "provider-secret",
      baseUrl: "https://example.test/v1/",
      model: "vendor-model-snapshot",
      sessionAnalysisInstructions: "Assess this session.",
      retryAssessmentInstructions: "Assess this retry.",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await provider.analyzeSessionRaw({
      scenarioSessionId: "private-session-id",
      analysisVersion: "p1.0:1:1",
      transcript: [],
      context: {
        scenarioBlock: "housing viewing",
        pendingSemanticCheckKeys: ["check.one"],
        allowedSkillKeys: ["s1", "s2", "s3", "s4", "s5", "truncated"],
        allowedExpressionKeys: ["e1"],
        targetSummary: "targets",
      },
    });

    expect(requests[0]?.url).toBe("https://example.test/v1/chat/completions");
    const body = JSON.parse(String(requests[0]?.init.body));
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(JSON.parse(body.messages[1].content).allowedSkillKeys).toHaveLength(
      5,
    );
    expect(String(requests[0]?.init.body)).not.toContain("private-session-id");
  });

  it("reports sanitized provider errors", async () => {
    const provider = new CompatiblePedagogyAnalysisProvider({
      apiKey: "provider-secret",
      baseUrl: "https://example.test/v1",
      model: "vendor-model-snapshot",
      sessionAnalysisInstructions: "Assess this session.",
      retryAssessmentInstructions: "Assess this retry.",
      fetchImpl: (async () =>
        Response.json(
          { error: { message: "No balance for provider-secret" } },
          { status: 402 },
        )) as typeof fetch,
    });

    await expect(
      provider.assessRetry({
        scenarioSessionId: "session",
        utterance: {
          role: "learner",
          modality: "speech",
          transcript: "Guten Tag.",
          speechMs: 1_000,
          isFinal: true,
          occurredAt: "2026-08-31T00:00:00.000Z",
          asrConfidence: 0.9,
          sourceTrust: "server_observed",
        },
      }),
    ).rejects.toThrow("No balance for [redacted]");
  });
});
