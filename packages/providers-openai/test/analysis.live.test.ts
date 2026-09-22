import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { SessionAnalysisSchema } from "@ai-tutor/contracts";
import { OpenAiPedagogyAnalysisProvider } from "../src/index.js";

const enabled = process.env.RUN_LIVE_OPENAI_TESTS === "1";
if (enabled) {
  try {
    process.loadEnvFile(resolve(process.cwd(), "..", "..", ".env.cloud"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}
const liveDescribe = enabled ? describe : describe.skip;

liveDescribe("live OpenAI structured analysis", () => {
  it("returns schema-valid German-session analysis through Responses", async () => {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey)
      throw new Error("OPENAI_API_KEY is required for the live smoke test");
    const provider = new OpenAiPedagogyAnalysisProvider({
      apiKey,
      model: process.env.OPENAI_ANALYSIS_MODEL ?? "gpt-5.2-2025-12-11",
      baseUrl:
        process.env.OPENAI_ANALYSIS_BASE_URL ?? "https://eu.api.openai.com",
      sessionAnalysisInstructions: prompt("session-analysis.p1.0.md"),
      retryAssessmentInstructions: prompt("retry-assessment.p1.1.md"),
    });
    const transcript = [
      turn("tutor", "Guten Tag. Wie kann ich Ihnen helfen?"),
      turn("learner", "Guten Tag. Ich interessiere mich für die Wohnung."),
      turn("tutor", "Sehr gern. Was möchten Sie wissen?"),
      turn("learner", "Wie hoch ist die Warmmiete genau?"),
      turn("tutor", "Sie beträgt achthundert Euro. Haben Sie noch eine Frage?"),
      turn("learner", "Ab wann kann ich in die Wohnung wohnen?"),
    ];
    const raw = await provider.analyzeSessionRaw({
      scenarioSessionId: "live-smoke-opaque",
      analysisVersion: "p1.0:1:1",
      transcript,
      context: {
        scenarioBlock: JSON.stringify({
          scenarioKey: "housing.viewing_apartment",
          objective: "ask rent and availability",
        }),
        pendingSemanticCheckKeys: [
          "expressed_interest",
          "asked_rent",
          "asked_availability",
        ],
        allowedSkillKeys: [
          "communication.ask_clarification",
          "grammar.case.dative.prepositions",
          "grammar.verb_preposition.interessieren_fuer",
        ],
        allowedExpressionKeys: ["expr.ich_interessiere_mich_fuer"],
        targetSummary:
          "Use sich interessieren für and ask clear follow-up questions.",
      },
    });
    expect(SessionAnalysisSchema.safeParse(raw).success).toBe(true);
  }, 90_000);

  it("accepts a corrected target embedded in a natural spoken retry", async () => {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey)
      throw new Error("OPENAI_API_KEY is required for the live smoke test");
    const provider = new OpenAiPedagogyAnalysisProvider({
      apiKey,
      model: process.env.OPENAI_ANALYSIS_MODEL ?? "gpt-5.2-2025-12-11",
      baseUrl:
        process.env.OPENAI_ANALYSIS_BASE_URL ?? "https://eu.api.openai.com",
      sessionAnalysisInstructions: prompt("session-analysis.p1.0.md"),
      retryAssessmentInstructions: prompt("retry-assessment.p1.1.md"),
    });

    const assessment = await provider.assessRetry({
      scenarioSessionId: "live-retry-smoke-opaque",
      utterance: turn(
        "learner",
        "Ich interessiere mich für die Wohnung. Wie hoch ist die Warmmiete?",
      ),
      retryTask: {
        prompt: "Zeige Interesse und stelle eine konkrete Frage zur Wohnung.",
        expectedElementsDe: ["sich für die Wohnung interessieren", "Warmmiete"],
      },
    });

    expect(assessment.producedTarget).toBe(true);
    expect(assessment.correctnessDe).not.toBe("incorrect");
  }, 30_000);
});

function turn(role: "learner" | "tutor", transcript: string) {
  return {
    role,
    modality: "speech" as const,
    transcript,
    speechMs: 2_000,
    isFinal: true,
    occurredAt: "2026-08-16T10:00:00.000Z",
    sourceTrust: "server_observed" as const,
  };
}
function prompt(name: string): string {
  const source = readFileSync(
    resolve(process.cwd(), "..", "..", "content", "prompts", name),
    "utf8",
  );
  const closing = source.indexOf("\n---", 4);
  return closing < 0 ? source : source.slice(closing + 4).trim();
}
